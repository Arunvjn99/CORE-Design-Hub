import { type HubState, type Insights, daysBetween, isAway, sprintName } from '@hub/contracts';
import { asc, eq, gte, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, requireAuth, tx } from '../context';
import { appUsageDaily, tickets, users } from '../db/schema';
import { listLeave } from './leave';

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekStart = (iso: string) => {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return addDays(iso, -((day + 6) % 7));
};
const avg = (xs: number[]) =>
  xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null;

/** Team-wide numbers for the dashboard's visual widgets. Everyone in the team can see these. */
export function insightsRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.get('/', async (c) => {
    const auth = requireAuth(c);
    const today = deps.today();
    const since90 = `${addDays(today, -90)}T00:00:00Z`;
    const result = await tx(deps, auth, async (t): Promise<Insights> => {
      const rows = await t
        .select({
          id: tickets.id,
          adoId: tickets.adoId,
          title: tickets.title,
          type: tickets.workItemType,
          state: tickets.hubState,
          iteration: tickets.iterationPath,
          parentAdoId: tickets.parentAdoId,
          parentTitle: tickets.parentTitle,
          parentType: tickets.parentType,
          assigneeId: tickets.assigneeId,
          dueDate: tickets.dueDate,
          url: tickets.url,
          startedAt: tickets.startedAt,
          createdAt: tickets.createdAt,
          doneAt: tickets.doneAt,
        })
        .from(tickets)
        .where(sql`${tickets.hubState} <> 'done' or ${tickets.doneAt} >= ${since90}`);
      const open = rows.filter((r) => r.state !== 'done');
      const done = rows.filter((r) => r.state === 'done' && r.doneAt);

      // Sprint: the iteration most open tickets sit in.
      const iterCount = new Map<string, number>();
      for (const r of open)
        if (r.iteration) iterCount.set(r.iteration, (iterCount.get(r.iteration) ?? 0) + 1);
      const sprintPath = [...iterCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      const inSprint = sprintPath ? rows.filter((r) => r.iteration === sprintPath) : [];
      const sprintDone = inSprint.filter((r) => r.state === 'done').length;

      const throughput = Array.from({ length: 14 }, (_, i) => {
        const date = addDays(today, i - 13);
        return { date, done: done.filter((r) => r.doneAt?.slice(0, 10) === date).length };
      });

      const since30 = addDays(today, -30);
      const types = new Map<string, { open: number; done: number }>();
      for (const r of rows) {
        const k = r.type ?? 'Other';
        const v = types.get(k) ?? { open: 0, done: 0 };
        if (r.state !== 'done') v.open += 1;
        else if ((r.doneAt ?? '').slice(0, 10) >= since30) v.done += 1;
        types.set(k, v);
      }
      const states: HubState[] = ['new', 'triage', 'in_progress', 'review', 'blocked'];

      // Parents: group children by parent; prefer parents with open child work.
      const byParent = new Map<
        number,
        { title: string; type: string | null; total: number; done: number }
      >();
      const allKids = await t
        .select({
          parent: tickets.parentAdoId,
          title: tickets.parentTitle,
          type: tickets.parentType,
          state: tickets.hubState,
        })
        .from(tickets)
        .where(sql`${tickets.parentAdoId} is not null`);
      for (const k of allKids) {
        if (!k.parent) continue;
        const v = byParent.get(k.parent) ?? {
          title: k.title ?? `#${k.parent}`,
          type: k.type,
          total: 0,
          done: 0,
        };
        v.total += 1;
        if (k.state === 'done') v.done += 1;
        byParent.set(k.parent, v);
      }
      const parentIds = [...byParent.keys()];
      const synced = parentIds.length
        ? await t
            .select({ id: tickets.id, adoId: tickets.adoId, url: tickets.url })
            .from(tickets)
            .where(inArray(tickets.adoId, parentIds))
        : [];
      const syncedBy = new Map(synced.map((s) => [s.adoId, s]));
      const parents = [...byParent.entries()]
        .filter(([, v]) => v.done < v.total)
        .sort(
          (a, b) => b[1].total - b[1].done - (a[1].total - a[1].done) || b[1].total - a[1].total,
        )
        .slice(0, 6)
        .map(([adoId, v]) => ({
          id: syncedBy.get(adoId)?.id ?? null,
          adoId,
          title: v.title,
          type: v.type,
          total: v.total,
          done: v.done,
          url: syncedBy.get(adoId)?.url ?? null,
        }));

      const people = await t
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(eq(users.active, true))
        .orderBy(asc(users.name));
      const leaveToday = (await listLeave(t, today, today)).filter(
        (l) => l.status === 'approved' && l.startDate <= today && l.endDate >= today,
      );
      const away = leaveToday.filter((l) => isAway(l.kind)).map((l) => l.user);
      const wfh = leaveToday.filter((l) => !isAway(l.kind)).map((l) => l.user);

      const span = (r: (typeof done)[number]) =>
        (Date.parse(r.doneAt as string) - Date.parse(r.startedAt ?? r.createdAt)) / 86_400_000;
      const thisWeek = weekStart(today);
      const weeks = Array.from({ length: 8 }, (_, i) => {
        const week = addDays(thisWeek, (i - 7) * 7);
        const end = addDays(week, 7);
        const spans = done
          .filter(
            (r) => (r.doneAt ?? '').slice(0, 10) >= week && (r.doneAt ?? '').slice(0, 10) < end,
          )
          .map(span)
          .filter((d) => Number.isFinite(d) && d >= 0);
        return { week, avgDays: avg(spans) };
      });
      const recentSpans = done
        .filter((r) => (r.doneAt ?? '').slice(0, 10) >= since30)
        .map(span)
        .filter((d) => Number.isFinite(d) && d >= 0);

      const usage = await t
        .select({
          day: appUsageDaily.day,
          designs: sql<number>`sum(${appUsageDaily.designs})::int`,
          runs: sql<number>`sum(${appUsageDaily.runs})::int`,
          tokens: sql<number>`sum(${appUsageDaily.inputTokens} + ${appUsageDaily.outputTokens})::float8`,
          cost: sql<number>`sum(${appUsageDaily.costUsd})::float8`,
        })
        .from(appUsageDaily)
        .where(gte(appUsageDaily.day, since30))
        .groupBy(appUsageDaily.day);
      const usageBy = new Map(usage.map((u) => [u.day, u]));

      return {
        sprint: {
          name: sprintName(sprintPath),
          total: inSprint.length,
          done: sprintDone,
          inProgress: inSprint.filter((r) => r.state === 'in_progress' || r.state === 'review')
            .length,
          pct: inSprint.length ? Math.round((sprintDone / inSprint.length) * 100) : 0,
        },
        throughput,
        typeMix: [...types.entries()]
          .map(([type, v]) => ({ type, ...v }))
          .filter((v) => v.open + v.done > 0)
          .sort((a, b) => b.open + b.done - (a.open + a.done)),
        stateMix: states.map((state) => ({
          state,
          count: open.filter((r) => r.state === state).length,
        })),
        parents,
        team: {
          size: people.length,
          available: Math.max(0, people.length - away.length),
          away,
          wfh,
        },
        cycle: { avgDays: avg(recentSpans), weeks },
        focus: {
          overdue: open.filter((r) => r.dueDate && r.dueDate < today).length,
          dueThisWeek: open.filter(
            (r) => r.dueDate && r.dueDate >= today && daysBetween(today, r.dueDate) <= 7,
          ).length,
          blocked: open.filter((r) => r.state === 'blocked').length,
          unassigned: open.filter((r) => !r.assigneeId).length,
        },
        ai: {
          designs: usage.reduce((a, u) => a + Number(u.designs), 0),
          runs: usage.reduce((a, u) => a + Number(u.runs), 0),
          tokens: usage.reduce((a, u) => a + Number(u.tokens), 0),
          costUsd: Math.round(usage.reduce((a, u) => a + Number(u.cost), 0) * 100) / 100,
          daily: Array.from({ length: 14 }, (_, i) => {
            const date = addDays(today, i - 13);
            const u = usageBy.get(date);
            return { date, designs: Number(u?.designs ?? 0), runs: Number(u?.runs ?? 0) };
          }),
        },
      };
    });
    return c.json(result);
  });

  return app;
}
