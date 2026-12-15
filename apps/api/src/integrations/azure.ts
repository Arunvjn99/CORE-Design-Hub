import type { HubState } from '@hub/contracts';

/** Azure DevOps REST client (api-version 7.1), personal access token auth. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AzureConfig {
  orgUrl: string;
  project: string;
  areaPaths: string[];
  token: string;
}

export interface AzureWorkItem {
  adoId: number;
  title: string;
  description: string | null;
  workItemType: string | null;
  adoState: string | null;
  assigneeName: string | null;
  assigneeEmail: string | null;
  areaPath: string | null;
  dueDate: string | null;
  priority: number | null;
  url: string;
  parentAdoId: number | null;
  iterationPath: string | null;
  tags: string[];
  boardColumn: string | null;
  severity: string | null;
  effort: number | null;
  commentCount: number;
  createdAt: string | null;
  activatedAt: string | null;
  closedAt: string | null;
  changedAt: string | null;
}

/** Just enough of a parent work item to label its children (parents may sit outside the area). */
export interface AzureParent {
  adoId: number;
  title: string;
  workItemType: string | null;
}

const API = 'api-version=7.1';
const FIELDS = [
  'System.Id',
  'System.Title',
  'System.Description',
  'System.WorkItemType',
  'System.State',
  'System.AssignedTo',
  'System.AreaPath',
  'Microsoft.VSTS.Scheduling.DueDate',
  'Microsoft.VSTS.Scheduling.TargetDate',
  'Microsoft.VSTS.Common.Priority',
  'System.Parent',
  'System.IterationPath',
  'System.Tags',
  'System.BoardColumn',
  'System.CommentCount',
  'System.CreatedDate',
  'System.ChangedDate',
  'Microsoft.VSTS.Common.ActivatedDate',
  'Microsoft.VSTS.Common.ClosedDate',
  'Microsoft.VSTS.Common.Severity',
  'Microsoft.VSTS.Scheduling.StoryPoints',
  'Microsoft.VSTS.Scheduling.Effort',
  'Microsoft.VSTS.Scheduling.OriginalEstimate',
];

const base = (orgUrl: string) => orgUrl.replace(/\/+$/, '');
const authHeader = (token: string) => `Basic ${Buffer.from(`:${token}`).toString('base64')}`;
/** WIQL string literal: single quotes doubled. */
const wiqlString = (v: string) => `'${v.replace(/'/g, "''")}'`;

export function buildWiql(project: string, areaPaths: string[]): string {
  const areas = areaPaths.map((a) => `[System.AreaPath] UNDER ${wiqlString(a)}`).join(' OR ');
  return [
    'SELECT [System.Id] FROM WorkItems',
    `WHERE [System.TeamProject] = ${wiqlString(project)}`,
    `AND (${areas})`,
    "AND [System.State] NOT IN ('Removed')",
    'AND [System.ChangedDate] >= @Today - 180',
    'ORDER BY [System.ChangedDate] DESC',
  ].join(' ');
}

/** First pass of the Hub's own state from the Azure state; people move it on from there. */
export function hubStateFromAzure(state: string | null): HubState {
  const s = (state ?? '').toLowerCase();
  if (['closed', 'done', 'completed', 'removed'].includes(s)) return 'done';
  if (['resolved', 'in review', 'review', 'ready for review'].includes(s)) return 'review';
  if (['blocked', 'on hold'].includes(s)) return 'blocked';
  if (['active', 'committed', 'in progress', 'doing', 'in design'].includes(s))
    return 'in_progress';
  return 'new';
}

const asString = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const asNumber = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const asDate = (v: unknown): string | null => {
  const s = asString(v);
  return s && Number.isFinite(Date.parse(s)) ? new Date(s).toISOString() : null;
};

export function mapWorkItem(raw: unknown, orgUrl: string, project: string): AzureWorkItem | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const item = raw as { id?: unknown; fields?: Record<string, unknown> };
  const f = item.fields ?? {};
  const id = typeof item.id === 'number' ? item.id : Number(f['System.Id']);
  const title = asString(f['System.Title']);
  if (!Number.isInteger(id) || !title) return null;
  const assigned = f['System.AssignedTo'];
  const assignedObj =
    typeof assigned === 'object' && assigned !== null
      ? (assigned as Record<string, unknown>)
      : null;
  const due =
    asString(f['Microsoft.VSTS.Scheduling.DueDate']) ??
    asString(f['Microsoft.VSTS.Scheduling.TargetDate']);
  const priority = Number(f['Microsoft.VSTS.Common.Priority']);
  return {
    adoId: id,
    title: title.slice(0, 500),
    description: asString(f['System.Description']),
    workItemType: asString(f['System.WorkItemType']),
    adoState: asString(f['System.State']),
    assigneeName: assignedObj ? asString(assignedObj['displayName']) : asString(assigned),
    assigneeEmail: assignedObj
      ? (asString(assignedObj['uniqueName'])?.toLowerCase() ?? null)
      : null,
    areaPath: asString(f['System.AreaPath']),
    dueDate: due ? due.slice(0, 10) : null,
    priority: Number.isInteger(priority) && priority >= 1 && priority <= 4 ? priority : null,
    url: `${base(orgUrl)}/${encodeURIComponent(project)}/_workitems/edit/${id}`,
    parentAdoId: (() => {
      const p = asNumber(f['System.Parent']);
      return p !== null && Number.isInteger(p) && p > 0 ? p : null;
    })(),
    iterationPath: asString(f['System.IterationPath']),
    tags: (asString(f['System.Tags']) ?? '')
      .split(';')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 20),
    boardColumn: asString(f['System.BoardColumn']),
    severity: asString(f['Microsoft.VSTS.Common.Severity']),
    effort:
      asNumber(f['Microsoft.VSTS.Scheduling.StoryPoints']) ??
      asNumber(f['Microsoft.VSTS.Scheduling.Effort']) ??
      asNumber(f['Microsoft.VSTS.Scheduling.OriginalEstimate']),
    commentCount: Math.max(0, Math.trunc(asNumber(f['System.CommentCount']) ?? 0)),
    createdAt: asDate(f['System.CreatedDate']),
    activatedAt: asDate(f['Microsoft.VSTS.Common.ActivatedDate']),
    closedAt: asDate(f['Microsoft.VSTS.Common.ClosedDate']),
    changedAt: asDate(f['System.ChangedDate']),
  };
}

/** Title and type of parent items that were not part of the sync (e.g. a Feature in another area). */
export async function fetchParents(
  cfg: AzureConfig,
  ids: number[],
  fetchFn: FetchLike = fetch,
): Promise<AzureParent[]> {
  const out: AzureParent[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const data = (await call(
      fetchFn,
      `${base(cfg.orgUrl)}/_apis/wit/workitemsbatch?${API}`,
      cfg.token,
      {
        method: 'POST',
        body: JSON.stringify({
          ids: ids.slice(i, i + 200),
          fields: ['System.Id', 'System.Title', 'System.WorkItemType'],
          errorPolicy: 'Omit',
        }),
      },
    )) as { value?: { id?: number; fields?: Record<string, unknown> }[] };
    for (const v of data.value ?? []) {
      const title = asString(v?.fields?.['System.Title']);
      if (typeof v?.id === 'number' && title)
        out.push({
          adoId: v.id,
          title: title.slice(0, 500),
          workItemType: asString(v.fields?.['System.WorkItemType']),
        });
    }
  }
  return out;
}

async function call(fetchFn: FetchLike, url: string, token: string, init: RequestInit = {}) {
  const res = await fetchFn(url, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: {
      authorization: authHeader(token),
      accept: 'application/json',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
    },
  });
  if (res.status === 401 || res.status === 203)
    throw new AzureError('The Azure token was refused. Check it has Work Items (Read) access.');
  if (res.status === 404)
    throw new AzureError('Azure organization, project or team not found.', true);
  if (!res.ok) throw new AzureError(`Azure DevOps answered ${res.status}.`);
  return res.json() as Promise<unknown>;
}

export class AzureError extends Error {
  constructor(
    message: string,
    readonly notFound = false,
  ) {
    super(message);
  }
}

/** Area paths of an Azure DevOps team (the team's "Areas" settings). */
export async function fetchTeamAreaPaths(
  cfg: Omit<AzureConfig, 'areaPaths'>,
  team: string,
  fetchFn: FetchLike = fetch,
): Promise<string[]> {
  let data: { values?: { value?: string }[]; defaultValue?: string };
  try {
    data = (await call(
      fetchFn,
      `${base(cfg.orgUrl)}/${encodeURIComponent(cfg.project)}/${encodeURIComponent(team)}/_apis/work/teamsettings/teamfieldvalues?${API}`,
      cfg.token,
    )) as typeof data;
  } catch (error) {
    if (error instanceof AzureError && error.notFound)
      throw new AzureError(`Team “${team}” was not found in project “${cfg.project}”.`);
    throw error;
  }
  const paths = (data.values ?? []).map((v) => v.value).filter((v): v is string => Boolean(v));
  if (paths.length === 0 && data.defaultValue) paths.push(data.defaultValue);
  if (paths.length === 0)
    throw new AzureError(`Team “${team}” has no area paths set in Azure DevOps.`);
  return paths;
}

export async function testAzure(
  cfg: Omit<AzureConfig, 'areaPaths'>,
  fetchFn: FetchLike = fetch,
): Promise<string> {
  let data: { name?: string };
  try {
    data = (await call(
      fetchFn,
      `${base(cfg.orgUrl)}/_apis/projects/${encodeURIComponent(cfg.project)}?${API}`,
      cfg.token,
    )) as { name?: string };
  } catch (error) {
    if (error instanceof AzureError && error.notFound)
      throw new AzureError(
        `Project “${cfg.project}” was not found in ${cfg.orgUrl}. Use the project name exactly as Azure DevOps shows it (it is in the board link, after the organization).`,
      );
    throw error;
  }
  return `Connected to project “${data.name ?? cfg.project}”.`;
}

export async function fetchWorkItemIds(
  cfg: AzureConfig,
  fetchFn: FetchLike = fetch,
): Promise<number[]> {
  const data = (await call(
    fetchFn,
    `${base(cfg.orgUrl)}/${encodeURIComponent(cfg.project)}/_apis/wit/wiql?$top=1000&${API}`,
    cfg.token,
    { method: 'POST', body: JSON.stringify({ query: buildWiql(cfg.project, cfg.areaPaths) }) },
  )) as { workItems?: { id: number }[] };
  return (data.workItems ?? []).map((w) => w.id).filter((id) => Number.isInteger(id));
}

export async function fetchWorkItems(
  cfg: AzureConfig,
  ids: number[],
  fetchFn: FetchLike = fetch,
): Promise<AzureWorkItem[]> {
  const out: AzureWorkItem[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i, i + 200);
    const data = (await call(
      fetchFn,
      `${base(cfg.orgUrl)}/_apis/wit/workitemsbatch?${API}`,
      cfg.token,
      {
        method: 'POST',
        body: JSON.stringify({ ids: batch, fields: FIELDS, errorPolicy: 'Omit' }),
      },
    )) as { value?: unknown[] };
    for (const raw of data.value ?? []) {
      const item = mapWorkItem(raw, cfg.orgUrl, cfg.project);
      if (item) out.push(item);
    }
  }
  return out;
}

/** Reads the work item id from an Azure DevOps service hook payload (workitem.* events). */
export function workItemIdFromHook(body: unknown): number | null {
  if (typeof body !== 'object' || body === null) return null;
  const resource = (body as { resource?: Record<string, unknown> }).resource;
  if (!resource) return null;
  const id = Number(resource['workItemId'] ?? resource['id']);
  return Number.isInteger(id) && id > 0 ? id : null;
}
