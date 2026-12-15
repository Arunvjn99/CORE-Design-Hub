import {
  createMemberSchema,
  type Member,
  type MemberSuggestion,
  type Role,
  updateMemberSchema,
} from '@hub/contracts';
import { and, asc, count, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, audit, requireAuth, requireRole, tx } from '../context';
import { appUsageDaily, attachments, leaves, ticketNotes, tickets, users } from '../db/schema';
import { badRequest, conflict, notFound } from '../lib/errors';
import { UNRECORDED } from '../services/analytics';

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
            ne(leaves.kind, 'wfh'),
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
        status: !u.active ? 'off' : u.externalId ? 'active' : 'invited',
        createdAt: u.createdAt,
      }));
    });
    return c.json(members);
  });

  /** Adds a person. They sign in with their usual CORE account (same email). */
  app.post('/', async (c) => {
    const auth = requireRole(c, 'admin', 'head');
    const body = createMemberSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest(body.error.issues[0]?.message ?? 'Check the fields.');
    if (body.data.role !== 'member' && auth.role !== 'admin')
      throw badRequest('Only an admin can add heads or admins.', 'FORBIDDEN_FIELD');
    const id = await tx(deps, auth, async (t) => {
      const [exists] = await t
        .select({ id: users.id, active: users.active })
        .from(users)
        .where(eq(users.email, body.data.email))
        .limit(1);
      if (exists)
        throw conflict(
          exists.active
            ? 'This person is already in the team.'
            : 'This person is in the team but turned off. Turn them back on instead.',
        );
      const [created] = await t
        .insert(users)
        .values({
          orgId: auth.orgId,
          email: body.data.email,
          name: body.data.name,
          role: body.data.role,
          title: body.data.title ?? null,
          skills: body.data.skills,
        })
        .returning({ id: users.id });
      if (!created) throw new Error('Insert failed');
      await audit(t, auth, 'member.added', created.id, {
        email: body.data.email,
        role: body.data.role,
      });
      return created.id;
    });
    return c.json({ id }, 201);
  });

  /** Removes an invite nobody has used. People with history are turned off instead. */
  app.delete('/:id', async (c) => {
    const auth = requireRole(c, 'admin');
    const id = c.req.param('id');
    if (id === auth.userId) throw badRequest('You cannot remove yourself.');
    await tx(deps, auth, async (t) => {
      const [u] = await t.select().from(users).where(eq(users.id, id)).limit(1);
      if (!u) throw notFound('Member');
      const [notes] = await t
        .select({ n: count() })
        .from(ticketNotes)
        .where(eq(ticketNotes.authorId, id));
      const used = Number(notes?.n ?? 0);
      const [files] = await t
        .select({ n: count() })
        .from(attachments)
        .where(eq(attachments.uploadedBy, id));
      if (u.externalId || used > 0 || Number(files?.n ?? 0) > 0)
        throw conflict(
          'This person has signed in or has work history. Turn them off instead, so their history stays.',
        );
      await t.update(tickets).set({ assigneeId: null }).where(eq(tickets.assigneeId, id));
      await t.execute(sql`update leaves set decided_by = null where decided_by = ${id}`);
      await t.delete(users).where(eq(users.id, id));
      await audit(t, auth, 'member.removed', id, { email: u.email });
    });
    return c.body(null, 204);
  });

  /** People active in CORE AI Studio or Core Pixel who are not in the Hub yet. */
  app.get('/suggestions', async (c) => {
    const auth = requireRole(c, 'admin', 'head');
    const rows = await tx(deps, auth, (t) =>
      t
        .select({
          email: appUsageDaily.email,
          apps: sql<string[]>`array_agg(distinct ${appUsageDaily.app})`,
          lastActive: sql<string>`max(${appUsageDaily.day})::text`,
        })
        .from(appUsageDaily)
        .where(
          sql`${appUsageDaily.email} <> ${UNRECORDED} and not exists (select 1 from users u where lower(u.email) = lower(${appUsageDaily.email}))`,
        )
        .groupBy(appUsageDaily.email)
        .orderBy(sql`max(${appUsageDaily.day}) desc`)
        .limit(50),
    );
    return c.json(
      rows.map((r): MemberSuggestion => ({
        email: r.email,
        apps: r.apps as MemberSuggestion['apps'],
        lastActive: r.lastActive,
      })),
    );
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
