import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Every table carries org_id and is protected by row-level security (see the hand-written policies
 * appended to the migrations). The app connects as hub_app, which is not the table owner, and sets
 * `app.org_id` (and, for session lookup, `app.session_hash`) per transaction.
 */

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'string' });

export const orgs = pgTable('orgs', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id),
    email: text('email').notNull(),
    name: text('name').notNull(),
    role: text('role').notNull().default('member'),
    title: text('title'),
    skills: jsonb('skills').$type<string[]>().notNull().default([]),
    active: boolean('active').notNull().default(true),
    externalId: text('external_id'),
    lastSeenAt: ts('last_seen_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_org_email').on(t.orgId, t.email),
    check('users_role_check', sql`${t.role} in ('admin','head','member')`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    /** sha256 of the cookie value; the raw token is never stored. */
    id: text('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    csrfToken: text('csrf_token').notNull(),
    expiresAt: ts('expires_at').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('sessions_user').on(t.userId)],
);

export const integrationSettings = pgTable('integration_settings', {
  orgId: uuid('org_id')
    .primaryKey()
    .references(() => orgs.id),
  azureOrgUrl: text('azure_org_url'),
  azureProject: text('azure_project'),
  azureAreaPaths: jsonb('azure_area_paths').$type<string[]>().notNull().default([]),
  azureTokenEnc: text('azure_token_enc'),
  azureWebhookSecretEnc: text('azure_webhook_secret_enc'),
  azureLastSyncAt: ts('azure_last_sync_at'),
  azureLastCount: integer('azure_last_count'),
  azureLastError: text('azure_last_error'),
  figmaTeamIds: jsonb('figma_team_ids').$type<string[]>().notNull().default([]),
  figmaTokenEnc: text('figma_token_enc'),
  figmaLastSyncAt: ts('figma_last_sync_at'),
  figmaLastCount: integer('figma_last_count'),
  figmaLastError: text('figma_last_error'),
  aiStudioUrl: text('ai_studio_url'),
  pixelUrl: text('pixel_url'),
  groqKeyEnc: text('groq_key_enc'),
  groqModel: text('groq_model'),
  analyticsStatus: jsonb('analytics_status').$type<AnalyticsStatus>().notNull().default({}),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const tickets = pgTable(
  'tickets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id),
    source: text('source').notNull(),
    adoId: integer('ado_id'),
    title: text('title').notNull(),
    description: text('description'),
    workItemType: text('work_item_type'),
    adoState: text('ado_state'),
    hubState: text('hub_state').notNull().default('new'),
    priority: integer('priority'),
    assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    adoAssignee: text('ado_assignee'),
    adoAssigneeEmail: text('ado_assignee_email'),
    areaPath: text('area_path'),
    dueDate: date('due_date', { mode: 'string' }),
    url: text('url'),
    figmaUrl: text('figma_url'),
    parentAdoId: integer('parent_ado_id'),
    parentTitle: text('parent_title'),
    parentType: text('parent_type'),
    iterationPath: text('iteration_path'),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'`),
    boardColumn: text('board_column'),
    severity: text('severity'),
    effort: numeric('effort', { precision: 8, scale: 2 }),
    commentCount: integer('comment_count').notNull().default(0),
    adoCreatedAt: ts('ado_created_at'),
    activatedAt: ts('activated_at'),
    closedAt: ts('closed_at'),
    adoChangedAt: ts('ado_changed_at'),
    startedAt: ts('started_at'),
    doneAt: ts('done_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('tickets_org_ado').on(t.orgId, t.adoId),
    index('tickets_org_assignee').on(t.orgId, t.assigneeId),
    index('tickets_org_parent').on(t.orgId, t.parentAdoId),
    check('tickets_source_check', sql`${t.source} in ('azure','manual')`),
    check(
      'tickets_state_check',
      sql`${t.hubState} in ('new','triage','in_progress','review','blocked','done')`,
    ),
  ],
);

export const ticketNotes = pgTable(
  'ticket_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id),
    kind: text('kind').notNull(),
    body: text('body').notNull(),
    remindOn: date('remind_on', { mode: 'string' }),
    private: boolean('private').notNull().default(false),
    editedAt: ts('edited_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('ticket_notes_ticket').on(t.ticketId),
    check(
      'ticket_notes_kind_check',
      sql`${t.kind} in ('comment','note','follow_up','state_change')`,
    ),
  ],
);

export const attachments = pgTable(
  'attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    contentType: text('content_type').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    sha256: text('sha256').notNull(),
    storageKey: text('storage_key').notNull(),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('attachments_ticket').on(t.ticketId)],
);

export const leaves = pgTable(
  'leaves',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    status: text('status').notNull().default('pending'),
    note: text('note'),
    decidedBy: uuid('decided_by').references(() => users.id),
    decidedAt: ts('decided_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('leaves_org_dates').on(t.orgId, t.startDate, t.endDate),
    check('leaves_kind_check', sql`${t.kind} in ('annual','sick','comp_off','wfh','other')`),
    check('leaves_status_check', sql`${t.status} in ('pending','approved','rejected','cancelled')`),
    check('leaves_dates_check', sql`${t.endDate} >= ${t.startDate}`),
  ],
);

export const figmaItems = pgTable(
  'figma_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id),
    kind: text('kind').notNull(),
    fileKey: text('file_key').notNull(),
    nodeId: text('node_id').notNull().default(''),
    name: text('name').notNull(),
    path: text('path').notNull(),
    thumbnailUrl: text('thumbnail_url'),
    lastModified: ts('last_modified'),
    syncedAt: ts('synced_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('figma_items_org_file_node').on(t.orgId, t.fileKey, t.nodeId),
    check('figma_items_kind_check', sql`${t.kind} in ('file','page','frame')`),
  ],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    target: text('target'),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('audit_org_created').on(t.orgId, t.createdAt)],
);

export type AnalyticsSourceStatus = { at: string; rows: number; error: string | null };
export type AnalyticsStatus = Partial<Record<'ai_studio' | 'pixel', AnalyticsSourceStatus>>;

/** Per person, per app, per day: designs, AI runs, tokens and cost (synced from the other apps). */
export const appUsageDaily = pgTable(
  'app_usage_daily',
  {
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id),
    app: text('app').notNull(),
    email: text('email').notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    designs: integer('designs').notNull().default(0),
    runs: integer('runs').notNull().default(0),
    inputTokens: bigint('input_tokens', { mode: 'number' }).notNull().default(0),
    outputTokens: bigint('output_tokens', { mode: 'number' }).notNull().default(0),
    costUsd: numeric('cost_usd', { precision: 12, scale: 4 }).notNull().default('0'),
    syncedAt: ts('synced_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'app_usage_daily_pk', columns: [t.orgId, t.app, t.email, t.day] }),
    check('app_usage_daily_app_check', sql`${t.app} in ('ai_studio','pixel')`),
  ],
);

/** Design pulse: people who joined a day's team design challenge. */
export const challengeEntries = pgTable(
  'challenge_entries',
  {
    orgId: uuid('org_id')
      .notNull()
      .references(() => orgs.id),
    day: date('day', { mode: 'string' }).notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: 'challenge_entries_pk', columns: [t.orgId, t.day, t.userId] })],
);
