import {
  canManageTeam,
  createLeaveSchema,
  decideLeaveSchema,
  isoDate,
  type Leave,
} from '@hub/contracts';
import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, audit, requireAuth, requireRole, tx } from '../context';
import type { Tx } from '../db/client';
import { leaves, users } from '../db/schema';
import { badRequest, forbidden, notFound } from '../lib/errors';

const decider = alias(users, 'decider');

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
