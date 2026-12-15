import { type HeadDashboard, type MyWork, daysBetween, isAway } from '@hub/contracts';
import { and, asc, eq, gte, isNotNull, lte, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, requireAuth, requireRole, tx } from '../context';
import { ticketNotes, tickets, users } from '../db/schema';
import { averageCycleDays, selectTickets, toTicket } from '../lib/mappers';
import { listLeave } from './leave';

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Monday of the week containing `iso`. */
const weekStart = (iso: string) => {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return addDays(iso, -((day + 6) % 7));
};

/** Open tickets each person can comfortably hold at once; capacity % is load against this. */
const TICKETS_PER_PERSON = 4;

export function dashboardRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.get('/team', async (c) => {
    const auth = requireRole(c, 'admin', 'head');
    const today = deps.today();
    const monday = weekStart(today);
    const friday = addDays(monday, 4);
    const result = await tx(deps, auth, async (t): Promise<HeadDashboard> => {
      const people = await t
        .select()
        .from(users)
        .where(eq(users.active, true))
        .orderBy(asc(users.name));
      const open = (await selectTickets(t).where(ne(tickets.hubState, 'done'))).map((r) =>
        toTicket(r, today),
      );
      const done = await t
        .select({
          createdAt: tickets.createdAt,
          startedAt: tickets.startedAt,
          doneAt: tickets.doneAt,
        })
        .from(tickets)
        .where(
          and(
            eq(tickets.hubState, 'done'),
            isNotNull(tickets.doneAt),
            gte(tickets.doneAt, `${addDays(today, -90)}T00:00:00Z`),
          ),
        );
      const week = await listLeave(t, monday, friday);
      const approved = week.filter((l) => l.status === 'approved' && isAway(l.kind));
      const awayToday = new Set(
        approved.filter((l) => l.startDate <= today && l.endDate >= today).map((l) => l.user.id),
      );
      const pending = (await listLeave(t, today, addDays(today, 365))).filter(
        (l) => l.status === 'pending',
      ).length;
      const leaveWeek = Array.from({ length: 5 }, (_, i) => {
        const date = addDays(monday, i);
        return {
          date,
          people: approved
            .filter((l) => l.startDate <= date && l.endDate >= date)
            .map((l) => l.user),
        };
      });
      const available = Math.max(1, people.filter((p) => !awayToday.has(p.id)).length);
      const assignedOpen = open.filter((tk) => tk.assignee).length;
      return {
        stats: {
          open: open.length,
          delayed: open.filter((tk) => tk.delayedDays > 0).length,
          unassigned: open.length - assignedOpen,
          onLeaveToday: awayToday.size,
          doneThisWeek: done.filter((d) => d.doneAt && d.doneAt.slice(0, 10) >= monday).length,
          avgCycleDays: averageCycleDays(done),
        },
        people: people.map((p) => ({
          user: { id: p.id, name: p.name, title: p.title },
          onLeave: awayToday.has(p.id),
          tickets: open
            .filter((tk) => tk.assignee?.id === p.id)
            .map(({ id, title, adoId, hubState, dueDate, delayedDays }) => ({
              id,
              title,
              adoId,
              hubState,
              dueDate,
              delayedDays,
            })),
        })),
        delays: open
          .filter((tk) => tk.delayedDays > 0 || tk.hubState === 'blocked')
          .sort((a, b) => b.delayedDays - a.delayedDays)
          .slice(0, 20),
        leaveWeek,
        pendingLeave: pending,
        capacityPct: Math.min(
          200,
          Math.round((assignedOpen / (available * TICKETS_PER_PERSON)) * 100),
        ),
      };
    });
    return c.json(result);
  });

  app.get('/me', async (c) => {
    const auth = requireAuth(c);
    const today = deps.today();
    const result = await tx(deps, auth, async (t): Promise<MyWork> => {
      const mine = (await selectTickets(t).where(eq(tickets.assigneeId, auth.userId))).map((r) =>
        toTicket(r, today),
      );
      const open = mine.filter((tk) => tk.hubState !== 'done');
      const doneRows = await t
        .select({
          createdAt: tickets.createdAt,
          startedAt: tickets.startedAt,
          doneAt: tickets.doneAt,
        })
        .from(tickets)
        .where(
          and(
            eq(tickets.assigneeId, auth.userId),
            eq(tickets.hubState, 'done'),
            isNotNull(tickets.doneAt),
          ),
        );
      const monthStart = `${today.slice(0, 8)}01`;
      const followUps = await t
        .select({
          ticketId: ticketNotes.ticketId,
          ticketTitle: tickets.title,
          body: ticketNotes.body,
          remindOn: ticketNotes.remindOn,
        })
        .from(ticketNotes)
        .innerJoin(tickets, eq(tickets.id, ticketNotes.ticketId))
        .where(
          and(
            eq(ticketNotes.authorId, auth.userId),
            eq(ticketNotes.kind, 'follow_up'),
            isNotNull(ticketNotes.remindOn),
            lte(ticketNotes.remindOn, addDays(today, 7)),
            ne(tickets.hubState, 'done'),
          ),
        )
        .orderBy(asc(ticketNotes.remindOn))
        .limit(20);
      const myLeave = await listLeave(t, addDays(today, -30), addDays(today, 180), auth.userId);
      return {
        tickets: open.sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')),
        followUpsDue: followUps.map((f) => ({ ...f, remindOn: f.remindOn ?? today })),
        leave: myLeave.filter((l) => l.status !== 'cancelled'),
        stats: {
          open: open.length,
          dueThisWeek: open.filter((tk) => tk.dueDate && daysBetween(today, tk.dueDate) <= 7)
            .length,
          doneThisMonth: doneRows.filter((d) => d.doneAt && d.doneAt.slice(0, 10) >= monthStart)
            .length,
          avgCycleDays: averageCycleDays(doneRows),
        },
      };
    });
    return c.json(result);
  });

  return app;
}
