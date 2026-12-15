import { z } from 'zod';

/* ───────── Shared basics ───────── */

export const roleSchema = z.enum(['admin', 'head', 'member']);
export type Role = z.infer<typeof roleSchema>;

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const errorBodySchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), requestId: z.string().optional() }),
});

export const userRefSchema = z.object({ id: z.uuid(), name: z.string() });
export type UserRef = z.infer<typeof userRefSchema>;

/* ───────── Auth ───────── */

export const authConfigSchema = z.object({
  mode: z.enum(['supabase', 'dev']),
  supabase: z.object({ url: z.url(), publishableKey: z.string().min(1) }).nullable(),
});
export type AuthConfig = z.infer<typeof authConfigSchema>;

export const supabaseSessionBodySchema = z.object({ accessToken: z.string().min(20).max(8000) });
export const devSignInBodySchema = z.object({
  email: z.email().max(320),
  name: z.string().trim().min(1).max(120),
});

export const appLinksSchema = z.object({
  aiStudioUrl: z.url().nullable(),
  pixelUrl: z.url().nullable(),
});
export type AppLinks = z.infer<typeof appLinksSchema>;

export const meSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: roleSchema,
  title: z.string().nullable(),
});
export type Me = z.infer<typeof meSchema>;

export const sessionSchema = z.object({
  user: meSchema,
  csrfToken: z.string(),
  apps: appLinksSchema,
});
export type Session = z.infer<typeof sessionSchema>;

/* ───────── People ───────── */

export const memberSchema = meSchema.extend({
  skills: z.array(z.string()),
  active: z.boolean(),
  lastSeenAt: z.string().nullable(),
  onLeaveToday: z.boolean(),
  openTickets: z.number().int(),
  /** invited: added on the Team page, has not signed in yet. */
  status: z.enum(['invited', 'active', 'off']),
  createdAt: z.string(),
});
export type Member = z.infer<typeof memberSchema>;

const memberName = z.string().trim().min(1).max(120);
const memberTitle = z.string().trim().max(120).nullable();
const memberSkills = z.array(z.string().trim().min(1).max(40)).max(20);

export const createMemberSchema = z
  .object({
    email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email')),
    name: memberName,
    role: roleSchema.default('member'),
    title: memberTitle.optional(),
    skills: memberSkills.default([]),
  })
  .strict();
export type CreateMemberInput = z.input<typeof createMemberSchema>;

/** People seen in CORE AI Studio or Core Pixel who are not in the Hub yet. */
export const memberSuggestionSchema = z.object({
  email: z.string(),
  apps: z.array(z.enum(['ai_studio', 'pixel'])),
  lastActive: isoDate,
});
export type MemberSuggestion = z.infer<typeof memberSuggestionSchema>;

export const updateMemberSchema = z
  .object({
    name: memberName.optional(),
    role: roleSchema.optional(),
    title: memberTitle.optional(),
    skills: memberSkills.optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');

/* ───────── Tickets ───────── */

export const hubStates = ['new', 'triage', 'in_progress', 'review', 'blocked', 'done'] as const;
export const hubStateSchema = z.enum(hubStates);
export type HubState = z.infer<typeof hubStateSchema>;
export const HUB_STATE_LABEL: Record<HubState, string> = {
  new: 'New',
  triage: 'Triage',
  in_progress: 'In progress',
  review: 'Review',
  blocked: 'Blocked',
  done: 'Done',
};

export const ticketSchema = z.object({
  id: z.uuid(),
  source: z.enum(['azure', 'manual']),
  adoId: z.number().int().nullable(),
  title: z.string(),
  workItemType: z.string().nullable(),
  adoState: z.string().nullable(),
  hubState: hubStateSchema,
  priority: z.number().int().min(1).max(4).nullable(),
  assignee: userRefSchema.nullable(),
  adoAssignee: z.string().nullable(),
  areaPath: z.string().nullable(),
  dueDate: isoDate.nullable(),
  url: z.string().nullable(),
  figmaUrl: z.string().nullable(),
  /** Days past the due date for open tickets; 0 when on time or done. */
  delayedDays: z.number().int(),
  /** Parent work item (Azure "System.Parent"), e.g. the Feature a Product Backlog Item belongs to. */
  parent: z
    .object({ adoId: z.number().int(), title: z.string().nullable(), type: z.string().nullable() })
    .nullable(),
  /** Child work items synced into the Hub (e.g. the Tasks under a Product Backlog Item). */
  children: z.object({ total: z.number().int(), done: z.number().int() }),
  sprint: z.string().nullable(),
  tags: z.array(z.string()),
  boardColumn: z.string().nullable(),
  severity: z.string().nullable(),
  effort: z.number().nullable(),
  commentCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Ticket = z.infer<typeof ticketSchema>;

/** Kind of work item: a parent (Epic/Feature), a story (PBI/User Story) or a child (Task/Bug). */
export function ticketLevel(type: string | null): 'parent' | 'story' | 'child' | 'other' {
  const t = (type ?? '').toLowerCase();
  if (t === 'epic' || t === 'feature') return 'parent';
  if (t === 'product backlog item' || t === 'user story' || t === 'requirement') return 'story';
  if (t === 'task' || t === 'bug' || t === 'issue') return 'child';
  return 'other';
}

/** Last part of an Azure iteration path ("CORE 2.0\\Sprint 42" → "Sprint 42"). */
export const sprintName = (path: string | null): string | null =>
  path ? (path.split('\\').filter(Boolean).pop() ?? null) : null;

export const ticketNoteSchema = z.object({
  id: z.uuid(),
  author: userRefSchema,
  /** comment: the whole team sees it; note: private to its author; follow_up: a dated reminder. */
  kind: z.enum(['comment', 'note', 'follow_up', 'state_change']),
  body: z.string(),
  remindOn: isoDate.nullable(),
  private: z.boolean(),
  editedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type TicketNote = z.infer<typeof ticketNoteSchema>;

export const attachmentSchema = z.object({
  id: z.uuid(),
  fileName: z.string(),
  contentType: z.string(),
  size: z.number().int(),
  uploadedBy: userRefSchema,
  createdAt: z.string(),
});
export type Attachment = z.infer<typeof attachmentSchema>;

export const ticketDetailSchema = ticketSchema.extend({
  description: z.string().nullable(),
  notes: z.array(ticketNoteSchema),
  attachments: z.array(attachmentSchema),
  /** The synced child work items (e.g. Tasks under this story), open first. */
  childItems: z.array(ticketSchema),
  /** The parent ticket's Hub id when the parent is synced too (to open it). */
  parentId: z.uuid().nullable(),
});
export type TicketDetail = z.infer<typeof ticketDetailSchema>;

export const createTicketSchema = z
  .object({
    title: z.string().trim().min(3).max(300),
    description: z.string().trim().max(10_000).optional(),
    assigneeId: z.uuid().nullable().optional(),
    dueDate: isoDate.nullable().optional(),
    priority: z.number().int().min(1).max(4).nullable().optional(),
  })
  .strict();

export const updateTicketSchema = z
  .object({
    hubState: hubStateSchema.optional(),
    assigneeId: z.uuid().nullable().optional(),
    dueDate: isoDate.nullable().optional(),
    priority: z.number().int().min(1).max(4).nullable().optional(),
    figmaUrl: z
      .string()
      .trim()
      .max(2000)
      .refine((v) => /^https:\/\/(www\.)?figma\.com\//.test(v), 'Paste a figma.com link')
      .nullable()
      .optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');

export const createNoteSchema = z
  .object({
    kind: z.enum(['comment', 'note', 'follow_up']),
    body: z.string().trim().min(1).max(5000),
    remindOn: isoDate.nullable().optional(),
  })
  .strict();

export const editNoteSchema = z.object({ body: z.string().trim().min(1).max(5000) }).strict();

export const ticketListQuerySchema = z.object({
  assignee: z.union([z.uuid(), z.literal('me'), z.literal('none')]).optional(),
  state: hubStateSchema.optional(),
  q: z.string().trim().max(200).optional(),
});

/* ───────── Leave ───────── */

export const leaveKindSchema = z.enum(['annual', 'sick', 'comp_off', 'wfh', 'other']);
/** Work from home keeps a person available; every other kind means they are away. */
export const isAway = (kind: LeaveKind): boolean => kind !== 'wfh';
export type LeaveKind = z.infer<typeof leaveKindSchema>;
export const leaveSchema = z.object({
  id: z.uuid(),
  user: userRefSchema,
  kind: leaveKindSchema,
  startDate: isoDate,
  endDate: isoDate,
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
  note: z.string().nullable(),
  decidedBy: userRefSchema.nullable(),
  createdAt: z.string(),
});
export type Leave = z.infer<typeof leaveSchema>;

export const createLeaveSchema = z
  .object({
    kind: leaveKindSchema,
    startDate: isoDate,
    endDate: isoDate,
    note: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((v) => v.endDate >= v.startDate, {
    message: 'End date is before start date',
    path: ['endDate'],
  });

export const decideLeaveSchema = z.object({ decision: z.enum(['approved', 'rejected']) }).strict();

export const leaveAdviceSchema = z.object({
  verdict: z.enum(['good', 'caution', 'avoid']),
  headline: z.string(),
  reasons: z.array(z.string()),
  workingDays: z.number().int(),
  teamSize: z.number().int(),
  days: z.array(
    z.object({
      date: isoDate,
      away: z.array(userRefSchema),
      wfh: z.array(userRefSchema),
      /** Share of the rest of the team that is away that day (0..1). */
      awayShare: z.number(),
    }),
  ),
  dueTickets: z.array(z.object({ id: z.uuid(), title: z.string(), dueDate: isoDate })),
  alternative: z
    .object({ startDate: isoDate, endDate: isoDate, maxAway: z.number().int() })
    .nullable(),
});
export type LeaveAdvice = z.infer<typeof leaveAdviceSchema>;

/* ───────── Integrations ───────── */

export const azureSettingsInputSchema = z
  .object({
    /** The organization link, or any board / backlog link copied from the browser. */
    orgUrl: z.string().trim().min(1).max(2000),
    project: z.string().trim().max(200).default(''),
    /** Area paths, one per entry. May be empty when a team (or a board link) is given. */
    areaPaths: z.array(z.string().trim().min(1).max(2000)).max(20).default([]),
    /** Azure DevOps team; its area paths are read from Azure when none are given. */
    team: z.string().trim().max(200).optional(),
    /** Personal access token. Leave out to keep the saved one. */
    token: z.string().trim().min(20).max(400).optional(),
  })
  .strict();
export type AzureSettingsInput = z.infer<typeof azureSettingsInputSchema>;

/**
 * One Figma source from what an admin pasted: a team id or team link → "123…", a file/design link →
 * "file:<key>". File links only need the token's "File content" permission.
 */
export function parseFigmaSource(raw: string): string | null {
  const v = raw.trim();
  if (/^\d{5,25}$/.test(v)) return v;
  if (/^file:[A-Za-z0-9]{10,64}$/.test(v)) return v;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return null;
  }
  if (!/(^|\.)figma\.com$/.test(url.hostname)) return null;
  const team = /\/team\/(\d{5,25})/.exec(url.pathname);
  if (team?.[1]) return team[1];
  const file = /\/(?:file|design|proto|board|slides|deck)\/([A-Za-z0-9]{10,64})/.exec(url.pathname);
  return file?.[1] ? `file:${file[1]}` : null;
}

export const figmaSettingsInputSchema = z
  .object({
    teamIds: z
      .array(
        z
          .string()
          .trim()
          .transform((v, ctx) => {
            const parsed = parseFigmaSource(v);
            if (!parsed) {
              ctx.addIssue({
                code: 'custom',
                message: `“${v.slice(0, 60)}” is not a Figma team id, team link or file link`,
              });
              return z.NEVER;
            }
            return parsed;
          }),
      )
      .min(1, 'Add at least one Figma team or file')
      .max(30),
    token: z.string().trim().min(20).max(400).optional(),
  })
  .strict();
export type FigmaSettingsInput = z.infer<typeof figmaSettingsInputSchema>;

export const syncStatusSchema = z.object({
  lastSyncAt: z.string().nullable(),
  lastSyncCount: z.number().int().nullable(),
  lastError: z.string().nullable(),
});

export const integrationsSchema = z.object({
  azure: syncStatusSchema.extend({
    configured: z.boolean(),
    orgUrl: z.string().nullable(),
    project: z.string().nullable(),
    areaPaths: z.array(z.string()),
    hasToken: z.boolean(),
    webhookUrl: z.string(),
    webhookSecretSet: z.boolean(),
  }),
  figma: syncStatusSchema.extend({
    configured: z.boolean(),
    teamIds: z.array(z.string()),
    hasToken: z.boolean(),
    fileCount: z.number().int(),
  }),
  apps: appLinksSchema,
  /** model: the one picked automatically from the models the key can use (null until first use). */
  groq: z.object({ configured: z.boolean(), model: z.string().nullable() }),
  analytics: z.object({
    sources: z.array(
      z.object({
        app: z.enum(['ai_studio', 'pixel']),
        connected: z.boolean(),
        lastSyncAt: z.string().nullable(),
        rows: z.number().int(),
        lastError: z.string().nullable(),
      }),
    ),
  }),
});
export type Integrations = z.infer<typeof integrationsSchema>;

export const testResultSchema = z.object({ ok: z.boolean(), message: z.string() });
export type TestResult = z.infer<typeof testResultSchema>;

export const groqSettingsInputSchema = z
  .object({
    /** Leave out to keep the saved key; null removes it. */
    apiKey: z
      .string()
      .trim()
      .regex(/^gsk_[A-Za-z0-9]{20,200}$/, 'A Groq key starts with gsk_ (copy the whole key)')
      .nullable()
      .optional(),
  })
  .strict();

export const aiAskSchema = z.object({ question: z.string().trim().min(2).max(500) }).strict();
export const aiAnswerSchema = z.object({
  answer: z.string(),
  sources: z.array(
    z.object({ kind: z.enum(['ticket', 'person', 'figma']), label: z.string(), id: z.string() }),
  ),
});
export type AiAnswer = z.infer<typeof aiAnswerSchema>;

/* ───────── Analytics (synced from CORE AI Studio and Core Pixel) ───────── */

export const APP_NAMES = { ai_studio: 'CORE AI Studio', pixel: 'Core Pixel' } as const;
export const analyticsAppSchema = z.enum(['ai_studio', 'pixel']);
const usageTotalsSchema = z.object({
  designs: z.number().int(),
  runs: z.number().int(),
  inputTokens: z.number().int(),
  outputTokens: z.number().int(),
  costUsd: z.number(),
});
export type UsageTotals = z.infer<typeof usageTotalsSchema>;
export const analyticsSchema = z.object({
  from: isoDate,
  to: isoDate,
  totals: usageTotalsSchema,
  byApp: z.array(usageTotalsSchema.extend({ app: analyticsAppSchema })),
  people: z.array(
    usageTotalsSchema.extend({
      email: z.string(),
      user: userRefSchema.nullable(),
      byApp: z.record(z.string(), usageTotalsSchema),
    }),
  ),
  daily: z.array(
    z.object({
      day: isoDate,
      ai_studio: z.number().int(),
      pixel: z.number().int(),
      tokens: z.number().int(),
    }),
  ),
  lastSyncAt: z.string().nullable(),
});
export type Analytics = z.infer<typeof analyticsSchema>;

/* ───────── Dashboards ───────── */

export const ticketMiniSchema = ticketSchema.pick({
  id: true,
  title: true,
  adoId: true,
  hubState: true,
  dueDate: true,
  delayedDays: true,
});

export const headDashboardSchema = z.object({
  stats: z.object({
    open: z.number().int(),
    delayed: z.number().int(),
    unassigned: z.number().int(),
    onLeaveToday: z.number().int(),
    doneThisWeek: z.number().int(),
    avgCycleDays: z.number().nullable(),
  }),
  people: z.array(
    z.object({
      user: userRefSchema.extend({ title: z.string().nullable() }),
      onLeave: z.boolean(),
      tickets: z.array(ticketMiniSchema),
    }),
  ),
  delays: z.array(ticketSchema),
  leaveWeek: z.array(z.object({ date: isoDate, people: z.array(userRefSchema) })),
  pendingLeave: z.number().int(),
  capacityPct: z.number().int(),
});
export type HeadDashboard = z.infer<typeof headDashboardSchema>;

export const myWorkSchema = z.object({
  tickets: z.array(ticketSchema),
  followUpsDue: z.array(
    z.object({ ticketId: z.uuid(), ticketTitle: z.string(), body: z.string(), remindOn: isoDate }),
  ),
  leave: z.array(leaveSchema),
  stats: z.object({
    open: z.number().int(),
    dueThisWeek: z.number().int(),
    doneThisMonth: z.number().int(),
    avgCycleDays: z.number().nullable(),
  }),
});
export type MyWork = z.infer<typeof myWorkSchema>;

/* ───────── Search ───────── */

export const figmaHitSchema = z.object({
  kind: z.enum(['file', 'page', 'frame']),
  name: z.string(),
  path: z.string(),
  url: z.string(),
  thumbnailUrl: z.string().nullable(),
  lastModified: z.string().nullable(),
});
export type FigmaHit = z.infer<typeof figmaHitSchema>;

export const searchResultSchema = z.object({
  tickets: z.array(ticketSchema),
  people: z.array(userRefSchema.extend({ title: z.string().nullable(), role: roleSchema })),
  figma: z.array(figmaHitSchema),
  apps: z.array(z.object({ name: z.string(), url: z.string() })),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

/* ───────── Audit ───────── */

export const auditEntrySchema = z.object({
  id: z.uuid(),
  actor: userRefSchema.nullable(),
  action: z.string(),
  target: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

/* ───────── Helpers shared by API and web ───────── */

export interface AzureLink {
  orgUrl: string;
  project: string | null;
  team: string | null;
}

/**
 * Reads organization, project and team from any Azure DevOps link, e.g.
 * https://dev.azure.com/Org/CORE%202.0/_boards/board/t/UX%20Team/Backlog%20items
 */
export function parseAzureLink(input: string): AzureLink | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const parts = url.pathname
    .split('/')
    .filter(Boolean)
    .map((p) => decodeURIComponent(p));
  let orgUrl: string;
  let rest: string[];
  if (url.hostname === 'dev.azure.com') {
    const org = parts[0];
    if (!org) return null;
    orgUrl = `https://dev.azure.com/${encodeURIComponent(org)}`;
    rest = parts.slice(1);
  } else if (url.hostname.endsWith('.visualstudio.com')) {
    orgUrl = `https://${url.hostname}`;
    rest = parts;
  } else return null;
  const project = rest[0] && !rest[0].startsWith('_') ? rest[0] : null;
  // Team boards: /_boards/board/t/<team>/... ; team backlogs: /_backlogs/backlog/<team>/...
  let team: string | null = null;
  const t = rest.indexOf('t');
  if (rest.includes('_boards') && t > 0 && rest[t + 1]) team = rest[t + 1] ?? null;
  const b = rest.indexOf('backlog');
  if (!team && rest.includes('_backlogs') && b > 0 && rest[b + 1]) team = rest[b + 1] ?? null;
  return { orgUrl, project, team };
}

/** Whole days between two ISO dates (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function delayedDays(dueDate: string | null, state: HubState, today: string): number {
  if (!dueDate || state === 'done') return 0;
  return Math.max(0, daysBetween(dueDate, today));
}

export function canManageTeam(role: Role): boolean {
  return role === 'admin' || role === 'head';
}

/** Builds the Figma link that opens a file, or one frame in it. */
export function figmaLink(fileKey: string, nodeId?: string | null): string {
  const base = `https://www.figma.com/design/${encodeURIComponent(fileKey)}`;
  return nodeId ? `${base}?node-id=${encodeURIComponent(nodeId.replace(':', '-'))}` : base;
}

/** Monday..Friday between two ISO dates, inclusive. */
export function workingDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400;) {
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6) out.push(d);
    d = new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  }
  return out;
}

/**
 * Plain advice for a leave request: how many teammates are away on each working day and which of
 * my open tasks fall due inside it. avoid: half the team (or more) is away on some day;
 * caution: a quarter or more is away, or my tasks fall due; good otherwise.
 */
export function adviseLeave(input: {
  days: { date: string; awayCount: number }[];
  teamSize: number;
  dueCount: number;
}): { verdict: 'good' | 'caution' | 'avoid'; maxShare: number } {
  const others = Math.max(1, input.teamSize - 1);
  const maxShare = Math.max(0, ...input.days.map((d) => d.awayCount / others));
  const verdict =
    maxShare >= 0.5 ? 'avoid' : maxShare >= 0.25 || input.dueCount > 0 ? 'caution' : 'good';
  return { verdict, maxShare };
}

/* ───────── Dashboard insights (visual widgets) ───────── */

export const insightsSchema = z.object({
  /** The sprint most open tickets are in, with its progress. */
  sprint: z.object({
    name: z.string().nullable(),
    total: z.number().int(),
    done: z.number().int(),
    inProgress: z.number().int(),
    pct: z.number().int(),
  }),
  /** Tickets finished per day (last 14 days). */
  throughput: z.array(z.object({ date: isoDate, done: z.number().int() })),
  /** Work item types: open and finished in the last 30 days. */
  typeMix: z.array(z.object({ type: z.string(), open: z.number().int(), done: z.number().int() })),
  /** Open tickets by Hub state. */
  stateMix: z.array(z.object({ state: hubStateSchema, count: z.number().int() })),
  /** Parents (Features / stories) with the most child work, and how much of it is done. */
  parents: z.array(
    z.object({
      id: z.uuid().nullable(),
      adoId: z.number().int(),
      title: z.string(),
      type: z.string().nullable(),
      total: z.number().int(),
      done: z.number().int(),
      url: z.string().nullable(),
    }),
  ),
  team: z.object({
    size: z.number().int(),
    available: z.number().int(),
    away: z.array(userRefSchema),
    wfh: z.array(userRefSchema),
  }),
  /** Average days from start to done, per week (last 8 weeks, oldest first). */
  cycle: z.object({
    avgDays: z.number().nullable(),
    weeks: z.array(z.object({ week: isoDate, avgDays: z.number().nullable() })),
  }),
  focus: z.object({
    overdue: z.number().int(),
    dueThisWeek: z.number().int(),
    blocked: z.number().int(),
    unassigned: z.number().int(),
  }),
  /** AI design usage across CORE AI Studio and Core Pixel (last 30 days). */
  ai: z.object({
    designs: z.number().int(),
    runs: z.number().int(),
    tokens: z.number(),
    costUsd: z.number(),
    daily: z.array(z.object({ date: isoDate, designs: z.number().int(), runs: z.number().int() })),
  }),
});
export type Insights = z.infer<typeof insightsSchema>;

/* ───────── Design pulse (daily trends, case studies, fact, team challenge) ───────── */

export const pulseKindSchema = z.enum(['trend', 'case_study', 'research', 'ai', 'tech']);
export type PulseKind = z.infer<typeof pulseKindSchema>;
export const PULSE_KIND_LABEL: Record<PulseKind, string> = {
  trend: 'Design trend',
  case_study: 'Case study',
  research: 'UX research',
  ai: 'AI',
  tech: 'Tech',
};

export const pulseItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  source: z.string(),
  kind: pulseKindSchema,
  publishedAt: z.string().nullable(),
  /** Same-origin image URL (the Hub relays article thumbnails), or null. */
  image: z.string().nullable(),
  summary: z.string().nullable(),
});
export type PulseItem = z.infer<typeof pulseItemSchema>;

export const pulseSchema = z.object({
  highlights: z.array(pulseItemSchema),
  items: z.array(pulseItemSchema),
  fact: z.object({ text: z.string(), source: z.string().nullable() }),
  challenge: z.object({
    day: isoDate,
    title: z.string(),
    brief: z.string(),
    minutes: z.number().int(),
    joined: z.boolean(),
    people: z.array(userRefSchema),
  }),
  updatedAt: z.string().nullable(),
  /** Sources that could not be read on the last refresh (shown quietly). */
  failedSources: z.array(z.string()),
});
export type Pulse = z.infer<typeof pulseSchema>;
