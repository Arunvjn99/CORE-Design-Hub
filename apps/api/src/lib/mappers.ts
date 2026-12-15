import { delayedDays, type HubState, sprintName, type Ticket } from '@hub/contracts';
import { eq, getTableColumns, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Tx } from '../db/client';
import { tickets, users } from '../db/schema';

export const assigneeUser = alias(users, 'assignee_user');

/** Base select for tickets with the assignee's name. */
export function selectTickets(t: Tx) {
  return t
    .select({
      ...getTableColumns(tickets),
      assigneeName: assigneeUser.name,
      childTotal: sql<number>`(select count(*) from tickets c where c.org_id = "tickets"."org_id" and c.parent_ado_id = "tickets"."ado_id")::int`,
      childDone: sql<number>`(select count(*) from tickets c where c.org_id = "tickets"."org_id" and c.parent_ado_id = "tickets"."ado_id" and c.hub_state = 'done')::int`,
    })
    .from(tickets)
    .leftJoin(assigneeUser, eq(assigneeUser.id, tickets.assigneeId));
}

export type TicketRow = typeof tickets.$inferSelect & {
  assigneeName: string | null;
  childTotal?: number | null;
  childDone?: number | null;
};

export function toTicket(row: TicketRow, today: string): Ticket {
  const hubState = row.hubState as HubState;
  return {
    id: row.id,
    source: row.source as Ticket['source'],
    adoId: row.adoId,
    title: row.title,
    workItemType: row.workItemType,
    adoState: row.adoState,
    hubState,
    priority: row.priority,
    assignee:
      row.assigneeId && row.assigneeName ? { id: row.assigneeId, name: row.assigneeName } : null,
    adoAssignee: row.adoAssignee,
    areaPath: row.areaPath,
    dueDate: row.dueDate,
    url: row.url,
    figmaUrl: row.figmaUrl,
    delayedDays: delayedDays(row.dueDate, hubState, today),
    parent: row.parentAdoId
      ? { adoId: row.parentAdoId, title: row.parentTitle, type: row.parentType }
      : null,
    children: { total: Number(row.childTotal ?? 0), done: Number(row.childDone ?? 0) },
    sprint: sprintName(row.iterationPath),
    tags: row.tags,
    boardColumn: row.boardColumn,
    severity: row.severity,
    effort: row.effort === null ? null : Number(row.effort),
    commentCount: row.commentCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Average days from start (or creation) to done, rounded to one decimal. */
export function averageCycleDays(
  rows: { createdAt: string; startedAt: string | null; doneAt: string | null }[],
): number | null {
  const spans = rows
    .filter((r) => r.doneAt)
    .map(
      (r) => (Date.parse(r.doneAt as string) - Date.parse(r.startedAt ?? r.createdAt)) / 86_400_000,
    )
    .filter((d) => Number.isFinite(d) && d >= 0);
  if (spans.length === 0) return null;
  return Math.round((spans.reduce((a, b) => a + b, 0) / spans.length) * 10) / 10;
}
