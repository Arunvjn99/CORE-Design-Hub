import { and, eq, gte, sql } from 'drizzle-orm';
import pg from 'pg';
import type { AppDeps } from '../context';
import { withOrg } from '../db/client';
import {
  type AnalyticsSourceStatus,
  type AnalyticsStatus,
  appUsageDaily,
  integrationSettings,
} from '../db/schema';

export type AnalyticsApp = 'ai_studio' | 'pixel';

export interface UsageRow {
  email: string;
  day: string;
  designs: number;
  runs: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
}

/** Days of history re-read on every sync (older days stay as they were). */
export const SYNC_DAYS = 120;

/**
 * Read-only queries against each app's own database (a SELECT-only role). Every row is one person
 * (by sign-in email) on one day. Designs = screens/pages the person produced.
 */
/** Core Pixel calls that did not record a person (older runs). Shown as "Not recorded". */
export const UNRECORDED = 'not-recorded@core-pixel.local';

export const SOURCE_SQL: Record<AnalyticsApp, string> = {
  // CORE AI Studio: pages created (screens), generation + workflow runs, tokens and cost.
  ai_studio: `
    with since as (select $1::date as d),
    pages as (
      select lower(u.email) email, p.created_at::date as day, count(*) n
      from project_pages p join users u on u.id = p.created_by, since
      where p.created_at >= since.d and u.email is not null group by 1, 2),
    gen as (
      select lower(u.email) email, r.started_at::date as day, count(*) n,
             sum(r.input_tokens) it, sum(r.output_tokens) ot
      from generation_runs r join users u on u.id = r.started_by, since
      where r.started_at >= since.d and u.email is not null group by 1, 2),
    wf as (
      select lower(u.email) email, w.created_at::date as day, count(*) n, sum(w.cost_usd) cost
      from workflow_runs w join users u on u.id = w.started_by, since
      where w.created_at >= since.d and u.email is not null group by 1, 2),
    keys as (select email, day from pages union select email, day from gen union select email, day from wf)
    select k.email, k.day::text as day,
           coalesce(pages.n, 0)::int designs,
           (coalesce(gen.n, 0) + coalesce(wf.n, 0))::int runs,
           coalesce(gen.it, 0)::bigint input_tokens,
           coalesce(gen.ot, 0)::bigint output_tokens,
           coalesce(wf.cost, 0)::float8 cost_usd
    from keys k
    left join pages using (email, day) left join gen using (email, day) left join wf using (email, day)`,
  // Core Pixel: screens built (first build per screen), every Claude call with tokens and cost.
  pixel: `
    with since as (select $1::date as d),
    ev as (
      select e.*, coalesce(lower(u.email), '${UNRECORDED}') email
      from since, usage_events e left join users u on u.id = e.user_id or u.supabase_id = e.user_id
      where e.created_at >= since.d),
    builds as (
      select email, min(created_at)::date as day, screen_id from ev
      where step = 'build' and screen_id is not null group by email, screen_id),
    designs as (select email, day, count(*) n from builds group by 1, 2),
    calls as (
      select email, created_at::date as day, count(*) n,
             sum(input_tokens + cache_read_tokens + cache_write_tokens) it,
             sum(output_tokens) ot, sum(cost_usd) cost
      from ev group by 1, 2),
    keys as (select email, day from designs union select email, day from calls)
    select k.email, k.day::text as day, coalesce(designs.n, 0)::int designs,
           coalesce(calls.n, 0)::int runs, coalesce(calls.it, 0)::bigint input_tokens,
           coalesce(calls.ot, 0)::bigint output_tokens, coalesce(calls.cost, 0)::float8 cost_usd
    from keys k left join designs using (email, day) left join calls using (email, day)`,
};

export function sourceUrls(deps: AppDeps): Partial<Record<AnalyticsApp, string>> {
  const c = deps.config;
  return {
    ...(c.ANALYTICS_AI_STUDIO_DATABASE_URL
      ? { ai_studio: c.ANALYTICS_AI_STUDIO_DATABASE_URL }
      : {}),
    ...(c.ANALYTICS_PIXEL_DATABASE_URL ? { pixel: c.ANALYTICS_PIXEL_DATABASE_URL } : {}),
  };
}

export type SourceReader = (app: AnalyticsApp, url: string, since: string) => Promise<UsageRow[]>;

/** Opens a short read-only session to the other app's database. */
export const readSource: SourceReader = async (app, url, since) => {
  const client = new pg.Client({
    connectionString: url,
    statement_timeout: 20_000,
    connectionTimeoutMillis: 5_000,
    application_name: 'core-design-hub-analytics',
  });
  await client.connect();
  try {
    await client.query('set session characteristics as transaction read only');
    const res = await client.query<UsageRow>(SOURCE_SQL[app], [since]);
    return res.rows.map((r) => ({
      email: String(r.email).toLowerCase(),
      day: String(r.day),
      designs: Number(r.designs),
      runs: Number(r.runs),
      input_tokens: Number(r.input_tokens),
      output_tokens: Number(r.output_tokens),
      cost_usd: Number(r.cost_usd),
    }));
  } finally {
    await client.end().catch(() => undefined);
  }
};

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

let running = false;

/** Pulls the last SYNC_DAYS days from each connected app into app_usage_daily. */
export async function syncAnalytics(
  deps: AppDeps,
  orgId: string,
  reader: SourceReader = readSource,
): Promise<AnalyticsStatus> {
  if (running) throw new Error('An analytics sync is already running.');
  running = true;
  try {
    const since = addDays(deps.today(), -SYNC_DAYS);
    const status: AnalyticsStatus = {};
    for (const [app, url] of Object.entries(sourceUrls(deps)) as [AnalyticsApp, string][]) {
      const at = new Date().toISOString();
      let result: AnalyticsSourceStatus;
      try {
        const rows = (await reader(app, url, since)).filter((r) => r.email.includes('@'));
        await withOrg(deps.db, orgId, async (t) => {
          await t
            .delete(appUsageDaily)
            .where(and(eq(appUsageDaily.app, app), gte(appUsageDaily.day, since)));
          for (let i = 0; i < rows.length; i += 500)
            await t.insert(appUsageDaily).values(
              rows.slice(i, i + 500).map((r) => ({
                orgId,
                app,
                email: r.email,
                day: r.day,
                designs: r.designs,
                runs: r.runs,
                inputTokens: r.input_tokens,
                outputTokens: r.output_tokens,
                costUsd: r.cost_usd.toFixed(4),
              })),
            );
        });
        result = { at, rows: rows.length, error: null };
      } catch (error) {
        deps.log.warn({ app, err: (error as Error).message }, 'analytics sync failed');
        result = { at, rows: 0, error: friendly(error) };
      }
      status[app] = result;
    }
    await withOrg(deps.db, orgId, async (t) => {
      await t.insert(integrationSettings).values({ orgId }).onConflictDoNothing();
      await t
        .update(integrationSettings)
        .set({ analyticsStatus: sql`analytics_status || ${JSON.stringify(status)}::jsonb` })
        .where(eq(integrationSettings.orgId, orgId));
    });
    return status;
  } finally {
    running = false;
  }
}

function friendly(error: unknown): string {
  const m = (error as { message?: string; code?: string }).message ?? '';
  const code = (error as { code?: string }).code;
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || /timeout/i.test(m))
    return 'Could not reach the app’s database.';
  if (code === '28P01') return 'The read-only database password was refused.';
  if (code === '42P01' || code === '42703')
    return 'The app’s database has a different layout than expected.';
  if (code === '42501') return 'The read-only role cannot read the needed tables.';
  return 'Sync failed. See the API log.';
}
