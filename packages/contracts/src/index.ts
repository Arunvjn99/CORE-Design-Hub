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
});
export type Member = z.infer<typeof memberSchema>;

export const updateMemberSchema = z
  .object({
    role: roleSchema.optional(),
    title: z.string().trim().max(120).nullable().optional(),
    skills: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    active: z.boolean().optional(),
  })
  .strict();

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
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Ticket = z.infer<typeof ticketSchema>;

export const ticketNoteSchema = z.object({
  id: z.uuid(),
  author: userRefSchema,
  kind: z.enum(['note', 'follow_up', 'state_change']),
  body: z.string(),
  remindOn: isoDate.nullable(),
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
    kind: z.enum(['note', 'follow_up']),
    body: z.string().trim().min(1).max(5000),
    remindOn: isoDate.nullable().optional(),
  })
  .strict();

export const ticketListQuerySchema = z.object({
  assignee: z.union([z.uuid(), z.literal('me'), z.literal('none')]).optional(),
  state: hubStateSchema.optional(),
  q: z.string().trim().max(200).optional(),
});

/* ───────── Leave ───────── */

export const leaveKindSchema = z.enum(['annual', 'sick', 'comp_off', 'other']);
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

export const figmaSettingsInputSchema = z
  .object({
    teamIds: z
      .array(
        z
          .string()
          .trim()
          .regex(/^\d{5,25}$/, 'A Figma team id is a long number'),
      )
      .min(1)
      .max(10),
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
});
export type Integrations = z.infer<typeof integrationsSchema>;

export const testResultSchema = z.object({ ok: z.boolean(), message: z.string() });
export type TestResult = z.infer<typeof testResultSchema>;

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
