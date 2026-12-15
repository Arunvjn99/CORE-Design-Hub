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

async function get(fetchFn: FetchLike, path: string, token: string): Promise<unknown> {
  const res = await fetchFn(`${API}${path}`, {
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
    headers: { 'x-figma-token': token, accept: 'application/json' },
  });
  if (res.status === 403 || res.status === 401)
    throw new FigmaError('The Figma token was refused.');
  if (res.status === 404) throw new FigmaError('Figma team or file not found.');
  if (res.status === 429)
    throw new FigmaError('Figma rate limit reached; try again in a few minutes.');
  if (!res.ok) throw new FigmaError(`Figma answered ${res.status}.`);
  return res.json();
}

export async function testFigma(token: string, fetchFn: FetchLike = fetch): Promise<string> {
  const me = (await get(fetchFn, '/me', token)) as { handle?: string; email?: string };
  return `Connected as ${me.handle ?? 'Figma user'}.`;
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

export async function indexFigmaTeams(
  token: string,
  teamIds: string[],
  fetchFn: FetchLike = fetch,
): Promise<FigmaIndexItem[]> {
  const items: FigmaIndexItem[] = [];
  let files = 0;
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
