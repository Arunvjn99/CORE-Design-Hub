import {
  adviseLeave,
  canManageTeam,
  isAway,
  type LeaveAdvice,
  workingDays,
  createLeaveSchema,
  decideLeaveSchema,
  daysBetween,
  isoDate,
  type Leave,
} from '@hub/contracts';
import { and, asc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, audit, requireAuth, requireRole, tx } from '../context';
import type { Tx } from '../db/client';
import { leaves, tickets, users } from '../db/schema';
import { badRequest, forbidden, notFound } from '../lib/errors';

const decider = alias(users, 'decider');

const nice = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export async function leaveAdvice(
  t: Tx,
  me: string,
  from: string,
  to: string,
  today: string,
): Promise<LeaveAdvice> {
  const team = await t
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(eq(users.active, true));
  const horizon = addDays(to, 45);
  // Pending requests count too: they are likely to be approved.
  const others = (await listLeave(t, from, horizon)).filter(
    (l) => l.user.id !== me && (l.status === 'approved' || l.status === 'pending'),
  );
  const onDay = (date: string) => others.filter((l) => l.startDate <= date && l.endDate >= date);
  const days = workingDays(from, to);
  const others1 = Math.max(1, team.length - 1);
  const dayRows = days.map((date) => {
    const here = onDay(date);
    const away = here.filter((l) => isAway(l.kind)).map((l) => l.user);
    return {
      date,
      away,
      wfh: here.filter((l) => !isAway(l.kind)).map((l) => l.user),
      awayShare: Math.round((away.length / others1) * 100) / 100,
    };
  });
  const due = await t
    .select({ id: tickets.id, title: tickets.title, dueDate: tickets.dueDate })
    .from(tickets)
    .where(
      and(
        eq(tickets.assigneeId, me),
        ne(tickets.hubState, 'done'),
        gte(tickets.dueDate, from),
        lte(tickets.dueDate, to),
      ),
    )
    .orderBy(asc(tickets.dueDate));
  const dueTickets = due.flatMap((d) => (d.dueDate ? [{ ...d, dueDate: d.dueDate }] : []));
  const { verdict } = adviseLeave({
    days: dayRows.map((d) => ({ date: d.date, awayCount: d.away.length })),
    teamSize: team.length,
    dueCount: dueTickets.length,
  });

  const reasons: string[] = [];
  const busiest = [...dayRows].sort((a, b) => b.away.length - a.away.length)[0];
  if (days.length === 0) reasons.push('These dates are a weekend, so no working days are used.');
  if (busiest && busiest.away.length > 0)
    reasons.push(
      `${busiest.away.length} of ${others1} teammates are away on ${nice(busiest.date)} (${busiest.away
        .map((u) => u.name)
        .join(', ')}).`,
    );
  else if (days.length > 0) reasons.push('Nobody else on the team is away on these days.');
  if (dueTickets.length > 0)
    reasons.push(
      `${dueTickets.length} of your open tasks ${dueTickets.length === 1 ? 'is' : 'are'} due in this period. Hand ${dueTickets.length === 1 ? 'it' : 'them'} over or move the due date.`,
    );
  if (from <= today) reasons.push('This starts today or earlier, so give your head a quick call.');

  // A calmer window of the same length within the next 45 days.
  let alternative: LeaveAdvice['alternative'] = null;
  if (verdict !== 'good' && days.length > 0) {
    const span = daysBetween(from, to);
    for (let start = addDays(from, 1); start <= addDays(to, 45 - span); start = addDays(start, 1)) {
      const end = addDays(start, span);
      const wd = workingDays(start, end);
      if (wd.length === 0) continue;
      const maxAway = Math.max(...wd.map((d) => onDay(d).filter((l) => isAway(l.kind)).length));
      if (maxAway / others1 < 0.25) {
        alternative = { startDate: start, endDate: end, maxAway };
        break;
      }
    }
  }
  const headline =
    verdict === 'good'
      ? 'Good time to take leave.'
      : verdict === 'caution'
        ? 'You can take it, but plan ahead.'
        : 'Not a good time: too many people are away.';
  return {
    verdict,
    headline,
    reasons,
    workingDays: days.length,
    teamSize: team.length,
    days: dayRows,
    dueTickets,
    alternative,
  };
}

export async function listLeave(
  t: Tx,
  from: string,
  to: string,
  userId?: string,
): Promise<Leave[]> {
  const rows = await t
    .select({ l: leaves, name: users.name, deciderName: decider.name })
    .from(leaves)
    .innerJoin(users, eq(users.id, leaves.userId))
    .leftJoin(decider, eq(decider.id, leaves.decidedBy))
    .where(
      and(
        lte(leaves.startDate, to),
        gte(leaves.endDate, from),
        userId ? eq(leaves.userId, userId) : undefined,
      ),
    )
    .orderBy(asc(leaves.startDate));
  return rows.map(({ l, name, deciderName }) => ({
    id: l.id,
    user: { id: l.userId, name },
    kind: l.kind as Leave['kind'],
    startDate: l.startDate,
    endDate: l.endDate,
    status: l.status as Leave['status'],
    note: l.note,
    decidedBy: l.decidedBy && deciderName ? { id: l.decidedBy, name: deciderName } : null,
    createdAt: l.createdAt,
  }));
}

export function leaveRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.get('/', async (c) => {
    const auth = requireAuth(c);
    const from = isoDate.safeParse(c.req.query('from'));
    const to = isoDate.safeParse(c.req.query('to'));
    if (!from.success || !to.success || to.data < from.data)
      throw badRequest('Give from and to dates.');
    return c.json(await tx(deps, auth, (t) => listLeave(t, from.data, to.data)));
  });

  /** "Can I take leave from … to …?" — who else is away, my tasks due, and a calmer window if needed. */
  app.get('/advice', async (c) => {
    const auth = requireAuth(c);
    const from = isoDate.safeParse(c.req.query('from'));
    const to = isoDate.safeParse(c.req.query('to'));
    if (!from.success || !to.success || to.data < from.data)
      throw badRequest('Give from and to dates.');
    if (daysBetween(from.data, to.data) > 60) throw badRequest('Ask about 60 days or fewer.');
    return c.json(
      await tx(deps, auth, (t) => leaveAdvice(t, auth.userId, from.data, to.data, deps.today())),
    );
  });

  app.post('/', async (c) => {
    const auth = requireAuth(c);
    const body = createLeaveSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest(body.error.issues[0]?.message ?? 'Check the dates.');
    const id = await tx(deps, auth, async (t) => {
      const [created] = await t
        .insert(leaves)
        .values({
          orgId: auth.orgId,
          userId: auth.userId,
          ...body.data,
          note: body.data.note ?? null,
        })
        .returning({ id: leaves.id });
      if (!created) throw new Error('Insert failed');
      await audit(t, auth, 'leave.requested', created.id, body.data);
      return created.id;
    });
    return c.json({ id }, 201);
  });

  app.post('/:id/decision', async (c) => {
    const auth = requireRole(c, 'admin', 'head');
    const body = decideLeaveSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest('Approve or reject.');
    await tx(deps, auth, async (t) => {
      const [l] = await t
        .select()
        .from(leaves)
        .where(eq(leaves.id, c.req.param('id')))
        .limit(1);
      if (!l) throw notFound('Leave');
      if (l.status !== 'pending') throw badRequest('This request was already decided.');
      if (l.userId === auth.userId && auth.role !== 'admin')
        throw forbidden('Ask another head or an admin to approve your own leave.');
      await t
        .update(leaves)
        .set({ status: body.data.decision, decidedBy: auth.userId, decidedAt: sql`now()` })
        .where(eq(leaves.id, l.id));
      await audit(t, auth, `leave.${body.data.decision}`, l.id, { userId: l.userId });
    });
    return c.body(null, 204);
  });

  app.post('/:id/cancel', async (c) => {
    const auth = requireAuth(c);
    await tx(deps, auth, async (t) => {
      const [l] = await t
        .select()
        .from(leaves)
        .where(eq(leaves.id, c.req.param('id')))
        .limit(1);
      if (!l) throw notFound('Leave');
      if (l.userId !== auth.userId && !canManageTeam(auth.role)) throw forbidden();
      if (l.status === 'cancelled' || l.status === 'rejected')
        throw badRequest('Nothing to cancel.');
      await t.update(leaves).set({ status: 'cancelled' }).where(eq(leaves.id, l.id));
      await audit(t, auth, 'leave.cancelled', l.id);
    });
    return c.body(null, 204);
  });

  return app;
}
