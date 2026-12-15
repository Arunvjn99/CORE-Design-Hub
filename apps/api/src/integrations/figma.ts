import type { FetchLike } from './azure';

/** Figma REST client (personal access token). Indexes files, pages and top-level frames for search. */
export interface FigmaIndexItem {
  kind: 'file' | 'page' | 'frame';
  fileKey: string;
  nodeId: string;
  name: string;
  path: string;
  thumbnailUrl: string | null;
  lastModified: string | null;
}

const API = 'https://api.figma.com/v1';
export const MAX_FILES = 300;
const MAX_NODES_PER_FILE = 150;
const FRAME_TYPES = new Set(['FRAME', 'SECTION', 'COMPONENT', 'COMPONENT_SET']);

export class FigmaError extends Error {}

/** Permissions (scopes) a Figma personal access token needs for the Hub. */
export const FIGMA_SCOPES_HELP =
  'In Figma: Settings → Security → Personal access tokens → Generate new token, with read access to ' +
  '“File content”, “File metadata” and “Projects” (and “Current user”). Paste the new token here.';

async function get(fetchFn: FetchLike, path: string, token: string): Promise<unknown> {
  const res = await fetchFn(`${API}${path}`, {
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
    headers: { 'x-figma-token': token, accept: 'application/json' },
  });
  if (res.status === 403 || res.status === 401) {
    // Figma explains the refusal in the body, e.g. "Invalid scope(s) ... requires the projects:read scope".
    const body = (await res.json().catch(() => null)) as { err?: string; message?: string } | null;
    const why = String(body?.err ?? body?.message ?? '');
    // Figma lists the token's scopes and then the one it needs: "...requires the projects:read scope".
    // Figma: "Invalid scope: [...]. This endpoint requires the file_read or files:read or projects:read scope."
    const needs = why.split(/requires?/i)[1] ?? '';
    const scope = /projects:read/.test(needs)
      ? 'projects:read'
      : (/([a-z_]+:[a-z_]+)/i.exec(needs)?.[1] ?? null);
    if (scope === 'projects:read')
      throw new FigmaError(
        'Your Figma token can’t list team projects (it needs the “Projects: read” permission, which ' +
          'Figma only offers on some plans). Either create a token with “Projects” read access, or ' +
          'paste Figma file links instead of the team — file links only need “File content” access.',
      );
    if (scope || /scope/i.test(why))
      throw new FigmaError(
        `Your Figma token is missing a permission${scope ? ` (${scope})` : ''}. ${FIGMA_SCOPES_HELP}`,
      );
    if (path.startsWith('/teams/'))
      throw new FigmaError(
        'Figma refused access to this team. Check the team id, and that the token’s owner is a member of the team. ' +
          FIGMA_SCOPES_HELP,
      );
    throw new FigmaError(
      `The Figma token was refused${why ? ` (${why})` : ''}. ${FIGMA_SCOPES_HELP}`,
    );
  }
  if (res.status === 404)
    throw new FigmaError(
      path.startsWith('/teams/')
        ? 'Figma team not found. Copy the number after /team/ in the team page link.'
        : 'Figma file not found.',
    );
  if (res.status === 429)
    throw new FigmaError('Figma rate limit reached; try again in a few minutes.');
  if (!res.ok) throw new FigmaError(`Figma answered ${res.status}.`);
  return res.json();
}

/** Checks the token AND the same team access the sync needs, so a passing test means sync works. */
export async function testFigma(
  token: string,
  fetchFn: FetchLike = fetch,
  teamIds: string[] = [],
): Promise<string> {
  const me = (await get(fetchFn, '/me', token)) as { handle?: string; email?: string };
  const teams: string[] = [];
  const { teams: teamOnly, files: fileKeys } = splitSources(teamIds);
  for (const key of fileKeys) {
    const f = (await get(fetchFn, `/files/${encodeURIComponent(key)}?depth=1`, token)) as {
      name?: string;
    };
    teams.push(`file “${f.name ?? key}”`);
  }
  for (const id of teamOnly) {
    const t = (await get(fetchFn, `/teams/${encodeURIComponent(id)}/projects`, token)) as {
      name?: string;
      projects?: unknown[];
    };
    teams.push(`${t.name ?? id} (${String(t.projects?.length ?? 0)} projects)`);
  }
  return `Connected as ${me.handle ?? 'Figma user'}.${teams.length ? ` Can read ${teams.join(', ')}.` : ''}`;
}

interface FigmaNode {
  id?: string;
  name?: string;
  type?: string;
  children?: FigmaNode[];
}

/** Pages and their top-level frames from a file document fetched with depth=2. */
export function nodesFromDocument(
  fileKey: string,
  fileName: string,
  doc: FigmaNode,
): FigmaIndexItem[] {
  const out: FigmaIndexItem[] = [];
  for (const page of doc.children ?? []) {
    if (!page.id || !page.name) continue;
    out.push({
      kind: 'page',
      fileKey,
      nodeId: page.id,
      name: page.name,
      path: `${fileName} › ${page.name}`,
      thumbnailUrl: null,
      lastModified: null,
    });
    for (const node of page.children ?? []) {
      if (out.length >= MAX_NODES_PER_FILE) return out;
      if (!node.id || !node.name || !FRAME_TYPES.has(node.type ?? '')) continue;
      out.push({
        kind: 'frame',
        fileKey,
        nodeId: node.id,
        name: node.name,
        path: `${fileName} › ${page.name} › ${node.name}`,
        thumbnailUrl: null,
        lastModified: null,
      });
    }
  }
  return out;
}

/** Splits saved sources into team ids and file keys ("file:<key>"). */
export function splitSources(sources: string[]): { teams: string[]; files: string[] } {
  return {
    teams: sources.filter((v) => /^\d+$/.test(v)),
    files: sources.filter((v) => v.startsWith('file:')).map((v) => v.slice(5)),
  };
}

export async function indexFigmaTeams(
  token: string,
  sources: string[],
  fetchFn: FetchLike = fetch,
): Promise<FigmaIndexItem[]> {
  const items: FigmaIndexItem[] = [];
  let files = 0;
  const { teams: teamIds, files: fileKeys } = splitSources(sources);
  // Files pasted directly: only need "File content" access.
  for (const key of fileKeys) {
    if (files >= MAX_FILES) return items;
    const doc = (await get(fetchFn, `/files/${encodeURIComponent(key)}?depth=2`, token)) as {
      name?: string;
      thumbnailUrl?: string;
      lastModified?: string;
      document?: FigmaNode;
    };
    files += 1;
    const name = doc.name ?? key;
    items.push({
      kind: 'file',
      fileKey: key,
      nodeId: '',
      name,
      path: `Files › ${name}`,
      thumbnailUrl: doc.thumbnailUrl ?? null,
      lastModified: doc.lastModified ?? null,
    });
    if (doc.document) items.push(...nodesFromDocument(key, name, doc.document));
  }
  for (const teamId of teamIds) {
    const team = (await get(fetchFn, `/teams/${encodeURIComponent(teamId)}/projects`, token)) as {
      name?: string;
      projects?: { id: string | number; name: string }[];
    };
    for (const project of team.projects ?? []) {
      const list = (await get(
        fetchFn,
        `/projects/${encodeURIComponent(String(project.id))}/files`,
        token,
      )) as {
        files?: { key: string; name: string; thumbnail_url?: string; last_modified?: string }[];
      };
      for (const file of list.files ?? []) {
        if (files >= MAX_FILES) return items;
        files += 1;
        items.push({
          kind: 'file',
          fileKey: file.key,
          nodeId: '',
          name: file.name,
          path: `${team.name ?? 'Team'} › ${project.name} › ${file.name}`,
          thumbnailUrl: file.thumbnail_url ?? null,
          lastModified: file.last_modified ?? null,
        });
        try {
          const doc = (await get(
            fetchFn,
            `/files/${encodeURIComponent(file.key)}?depth=2`,
            token,
          )) as { document?: FigmaNode };
          if (doc.document) items.push(...nodesFromDocument(file.key, file.name, doc.document));
        } catch (error) {
          if (error instanceof FigmaError && /rate limit/.test(error.message)) throw error;
          // A file we cannot open (permissions, branch) still shows up by name.
        }
      }
    }
  }
  return items;
}
