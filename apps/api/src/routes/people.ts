import { type Member, type Role, updateMemberSchema } from '@hub/contracts';
import { and, asc, count, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, audit, requireAuth, requireRole, tx } from '../context';
import { leaves, tickets, users } from '../db/schema';
import { badRequest, notFound } from '../lib/errors';

export function peopleRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.get('/', async (c) => {
    const auth = requireAuth(c);
    const today = deps.today();
    const members = await tx(deps, auth, async (t) => {
      const rows = await t.select().from(users).orderBy(asc(users.name));
      const open = await t
        .select({ id: tickets.assigneeId, n: count() })
        .from(tickets)
        .where(ne(tickets.hubState, 'done'))
        .groupBy(tickets.assigneeId);
      const away = await t
        .select({ id: leaves.userId })
        .from(leaves)
        .where(
          and(
            eq(leaves.status, 'approved'),
            lte(leaves.startDate, today),
            gte(leaves.endDate, today),
          ),
        );
      const openBy = new Map(open.map((o) => [o.id, Number(o.n)]));
      const awaySet = new Set(away.map((a) => a.id));
      return rows.map((u): Member => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role as Role,
        title: u.title,
        skills: u.skills,
        active: u.active,
        lastSeenAt: u.lastSeenAt,
        onLeaveToday: awaySet.has(u.id),
        openTickets: openBy.get(u.id) ?? 0,
      }));
    });
    return c.json(members);
  });

  app.patch('/:id', async (c) => {
    const auth = requireRole(c, 'admin', 'head');
    const id = c.req.param('id');
    const body = updateMemberSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest(body.error.issues[0]?.message ?? 'Check the fields.');
    // Only admins change roles or turn accounts off; heads edit titles and skills.
    if ((body.data.role !== undefined || body.data.active !== undefined) && auth.role !== 'admin')
      throw badRequest('Only an admin can change roles or turn accounts off.', 'FORBIDDEN_FIELD');
    if (id === auth.userId && (body.data.role !== undefined || body.data.active === false))
      throw badRequest('You cannot change your own role or turn yourself off.');
    await tx(deps, auth, async (t) => {
      const [u] = await t.select({ id: users.id }).from(users).where(eq(users.id, id)).limit(1);
      if (!u) throw notFound('Member');
      await t.update(users).set(body.data).where(eq(users.id, id));
      await audit(t, auth, 'member.updated', id, body.data);
      if (body.data.active === false)
        await t.execute(sql`delete from sessions where user_id = ${id}`);
    });
    return c.body(null, 204);
  });

  return app;
}
