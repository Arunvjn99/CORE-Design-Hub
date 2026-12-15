import { type Analytics, type UsageTotals } from '@hub/contracts';
import { asc, gte, lte, and, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, audit, requireAuth, requireRole, tx } from '../context';
import { withOrg } from '../db/client';
import { appUsageDaily, integrationSettings, users } from '../db/schema';
import { badRequest } from '../lib/errors';
import { sourceUrls, syncAnalytics } from '../services/analytics';

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const zero = (): UsageTotals => ({
  designs: 0,
  runs: 0,
  inputTokens: 0,
  outputTokens: 0,
  costUsd: 0,
});
function add(
  a: UsageTotals,
  r: {
    designs: number;
    runs: number;
    inputTokens: number;
    outputTokens: number;
    costUsd: string | number;
  },
) {
  a.designs += r.designs;
  a.runs += r.runs;
  a.inputTokens += Number(r.inputTokens);
  a.outputTokens += Number(r.outputTokens);
  a.costUsd = Math.round((a.costUsd + Number(r.costUsd)) * 10_000) / 10_000;
}

export function analyticsRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.get('/', async (c) => {
    const auth = requireAuth(c);
    const days = Number(c.req.query('days') ?? 30);
    if (![7, 30, 90].includes(days)) throw badRequest('Pick 7, 30 or 90 days.');
    const to = deps.today();
    const from = addDays(to, -(days - 1));
    const result = await tx(deps, auth, async (t): Promise<Analytics> => {
      const rows = await t
        .select()
        .from(appUsageDaily)
        .where(and(gte(appUsageDaily.day, from), lte(appUsageDaily.day, to)))
        .orderBy(asc(appUsageDaily.day));
      const people = await t
        .select({ id: users.id, name: users.name, email: sql<string>`lower(${users.email})` })
        .from(users);
      const byEmail = new Map(people.map((p) => [p.email, { id: p.id, name: p.name }]));
      const [s] = await t.select().from(integrationSettings).limit(1);

      const totals = zero();
      const byApp = new Map<string, UsageTotals>();
      const per = new Map<string, Analytics['people'][number]>();
      const daily = new Map<string, Analytics['daily'][number]>();
      for (let d = from; d <= to; d = addDays(d, 1))
        daily.set(d, { day: d, ai_studio: 0, pixel: 0, tokens: 0 });
      for (const r of rows) {
        add(totals, r);
        const a = byApp.get(r.app) ?? zero();
        add(a, r);
        byApp.set(r.app, a);
        const p =
          per.get(r.email) ??
          ({
            email: r.email,
            user: byEmail.get(r.email) ?? null,
            byApp: {},
            ...zero(),
          } as Analytics['people'][number]);
        add(p, r);
        const pa = p.byApp[r.app] ?? zero();
        add(pa, r);
        p.byApp[r.app] = pa;
        per.set(r.email, p);
        const d = daily.get(r.day);
        if (d) {
          d[r.app as 'ai_studio' | 'pixel'] += r.designs;
          d.tokens += Number(r.inputTokens) + Number(r.outputTokens);
        }
      }
      const status = s?.analyticsStatus ?? {};
      const last = [status.ai_studio?.at, status.pixel?.at].filter(Boolean).sort().at(-1) ?? null;
      return {
        from,
        to,
        totals,
        byApp: (['ai_studio', 'pixel'] as const).map((app) => ({
          app,
          ...(byApp.get(app) ?? zero()),
        })),
        people: [...per.values()].sort((a, b) => b.designs - a.designs || b.runs - a.runs),
        daily: [...daily.values()],
        lastSyncAt: last,
      };
    });
    return c.json(result);
  });

  app.post('/sync', async (c) => {
    const auth = requireRole(c, 'admin');
    if (Object.keys(sourceUrls(deps)).length === 0)
      throw badRequest('No app databases are connected yet. They are set up on the server.');
    const status = await syncAnalytics(deps, auth.orgId);
    await withOrg(deps.db, auth.orgId, (t) => audit(t, auth, 'analytics.synced', null, status));
    const errors = Object.entries(status).filter(([, v]) => v?.error);
    return c.json({
      ok: errors.length === 0,
      message: errors.length
        ? errors
            .map(([k, v]) => `${k === 'ai_studio' ? 'AI Studio' : 'Core Pixel'}: ${v?.error}`)
            .join(' ')
        : `Synced ${Object.values(status).reduce((n, v) => n + (v?.rows ?? 0), 0)} rows.`,
    });
  });

  return app;
}
