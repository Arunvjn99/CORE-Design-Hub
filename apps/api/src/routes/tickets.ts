import { randomUUID } from 'node:crypto';
import {
  canManageTeam,
  createNoteSchema,
  editNoteSchema,
  createTicketSchema,
  HUB_STATE_LABEL,
  type TicketDetail,
  ticketListQuerySchema,
  updateTicketSchema,
} from '@hub/contracts';
import { and, asc, desc, eq, ilike, isNull, or, type SQL, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, type AuthInfo, audit, requireAuth, tx } from '../context';
import type { Tx } from '../db/client';
import { attachments, ticketNotes, tickets, users } from '../db/schema';
import { sha256 } from '../lib/crypto';
import { ApiError, badRequest, forbidden, notFound } from '../lib/errors';
import { selectTickets, toTicket } from '../lib/mappers';
import { ALLOWED_TYPES, MAX_UPLOAD_BYTES } from '../lib/storage';

async function loadTicket(t: Tx, id: string) {
  const [row] = await selectTickets(t).where(eq(tickets.id, id)).limit(1);
  if (!row) throw notFound('Ticket');
  return row;
}

/** Members change tickets that are theirs or unassigned; heads and admins change any. */
function assertCanEdit(auth: AuthInfo, assigneeId: string | null) {
  if (canManageTeam(auth.role)) return;
  if (assigneeId && assigneeId !== auth.userId)
    throw forbidden('This ticket belongs to someone else.');
}

const safeFileName = (name: string) => name.replace(/[^\w.\- ()]+/g, '_').slice(0, 150) || 'file';

export function ticketRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.get('/', async (c) => {
    const auth = requireAuth(c);
    const query = ticketListQuerySchema.safeParse(c.req.query());
    if (!query.success) throw badRequest('Bad filter.');
    const { assignee, state, q } = query.data;
    const where: SQL[] = [];
    if (assignee === 'me') where.push(eq(tickets.assigneeId, auth.userId));
    else if (assignee === 'none') where.push(isNull(tickets.assigneeId));
    else if (assignee) where.push(eq(tickets.assigneeId, assignee));
    if (state) where.push(eq(tickets.hubState, state));
    if (q) {
      const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
      const asId = Number(q.replace(/^#|^AB#/i, ''));
      const match = or(
        ilike(tickets.title, like),
        ilike(tickets.areaPath, like),
        Number.isInteger(asId) && asId > 0 ? eq(tickets.adoId, asId) : undefined,
      );
      if (match) where.push(match);
    }
    const rows = await tx(deps, auth, (t) =>
      selectTickets(t)
        .where(where.length ? and(...where) : undefined)
        .orderBy(
          sql`${tickets.hubState} = 'done'`,
          sql`${tickets.dueDate} asc nulls last`,
          desc(tickets.updatedAt),
        )
        .limit(500),
    );
    const today = deps.today();
    return c.json(rows.map((r) => toTicket(r, today)));
  });

  app.post('/', async (c) => {
    const auth = requireAuth(c);
    const body = createTicketSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest(body.error.issues[0]?.message ?? 'Check the fields.');
    const row = await tx(deps, auth, async (t) => {
      if (body.data.assigneeId && body.data.assigneeId !== auth.userId && !canManageTeam(auth.role))
        throw forbidden('Only a design head can assign tickets to others.');
      const [created] = await t
        .insert(tickets)
        .values({
          orgId: auth.orgId,
          source: 'manual',
          title: body.data.title,
          description: body.data.description ?? null,
          assigneeId: body.data.assigneeId ?? null,
          dueDate: body.data.dueDate ?? null,
          priority: body.data.priority ?? null,
          hubState: 'new',
        })
        .returning({ id: tickets.id });
      if (!created) throw new Error('Insert failed');
      await audit(t, auth, 'ticket.created', created.id, { title: body.data.title });
      return loadTicket(t, created.id);
    });
    return c.json(toTicket(row, deps.today()), 201);
  });

  app.get('/:id', async (c) => {
    const auth = requireAuth(c);
    const id = c.req.param('id');
    const detail = await tx(deps, auth, async (t): Promise<TicketDetail> => {
      const row = await loadTicket(t, id);
      const notes = await t
        .select({ n: ticketNotes, authorName: users.name })
        .from(ticketNotes)
        .innerJoin(users, eq(users.id, ticketNotes.authorId))
        .where(eq(ticketNotes.ticketId, id))
        .orderBy(desc(ticketNotes.createdAt));
      const files = await t
        .select({ a: attachments, by: users.name })
        .from(attachments)
        .innerJoin(users, eq(users.id, attachments.uploadedBy))
        .where(eq(attachments.ticketId, id))
        .orderBy(desc(attachments.createdAt));
      const kids = row.adoId
        ? await selectTickets(t)
            .where(eq(tickets.parentAdoId, row.adoId))
            .orderBy(sql`${tickets.hubState} = 'done'`, asc(tickets.adoId))
            .limit(100)
        : [];
      const [parentRow] = row.parentAdoId
        ? await t
            .select({ id: tickets.id })
            .from(tickets)
            .where(eq(tickets.adoId, row.parentAdoId))
            .limit(1)
        : [];
      return {
        ...toTicket(row, deps.today()),
        description: row.description,
        childItems: kids.map((k) => toTicket(k, deps.today())),
        parentId: parentRow?.id ?? null,
        notes: notes.map(({ n, authorName }) => ({
          id: n.id,
          author: { id: n.authorId, name: authorName },
          kind: n.kind as TicketDetail['notes'][number]['kind'],
          body: n.body,
          remindOn: n.remindOn,
          private: n.private,
          editedAt: n.editedAt,
          createdAt: n.createdAt,
        })),
        attachments: files.map(({ a, by }) => ({
          id: a.id,
          fileName: a.fileName,
          contentType: a.contentType,
          size: a.size,
          uploadedBy: { id: a.uploadedBy, name: by },
          createdAt: a.createdAt,
        })),
      };
    });
    return c.json(detail);
  });

  app.patch('/:id', async (c) => {
    const auth = requireAuth(c);
    const id = c.req.param('id');
    const body = updateTicketSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest(body.error.issues[0]?.message ?? 'Check the fields.');
    const row = await tx(deps, auth, async (t) => {
      const current = await loadTicket(t, id);
      assertCanEdit(auth, current.assigneeId);
      const { hubState, assigneeId, dueDate, priority, figmaUrl } = body.data;
      if (assigneeId !== undefined && assigneeId !== auth.userId && !canManageTeam(auth.role))
        throw forbidden('Only a design head can assign tickets to others.');
      if (assigneeId) {
        const [u] = await t
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.id, assigneeId), eq(users.active, true)))
          .limit(1);
        if (!u) throw badRequest('That person is not an active member.');
      }
      await t
        .update(tickets)
        .set({
          ...(hubState !== undefined ? { hubState } : {}),
          ...(assigneeId !== undefined ? { assigneeId } : {}),
          ...(dueDate !== undefined ? { dueDate } : {}),
          ...(priority !== undefined ? { priority } : {}),
          ...(figmaUrl !== undefined ? { figmaUrl } : {}),
          ...(hubState === 'in_progress' && !current.startedAt ? { startedAt: sql`now()` } : {}),
          ...(hubState === 'done' ? { doneAt: sql`now()` } : hubState ? { doneAt: null } : {}),
          updatedAt: sql`now()`,
        })
        .where(eq(tickets.id, id));
      if (hubState && hubState !== current.hubState) {
        await t.insert(ticketNotes).values({
          orgId: auth.orgId,
          ticketId: id,
          authorId: auth.userId,
          kind: 'state_change',
          body: `Moved to ${HUB_STATE_LABEL[hubState]}`,
        });
      }
      await audit(t, auth, 'ticket.updated', id, body.data);
      return loadTicket(t, id);
    });
    return c.json(toTicket(row, deps.today()));
  });

  app.post('/:id/notes', async (c) => {
    const auth = requireAuth(c);
    const id = c.req.param('id');
    const body = createNoteSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest(body.error.issues[0]?.message ?? 'Write something first.');
    await tx(deps, auth, async (t) => {
      await loadTicket(t, id);
      await t.insert(ticketNotes).values({
        orgId: auth.orgId,
        ticketId: id,
        authorId: auth.userId,
        kind: body.data.kind,
        body: body.data.body,
        // "My notes" are private: row-level security lets only the author read them.
        private: body.data.kind === 'note',
        remindOn: body.data.kind === 'follow_up' ? (body.data.remindOn ?? null) : null,
      });
      await t
        .update(tickets)
        .set({ updatedAt: sql`now()` })
        .where(eq(tickets.id, id));
      await audit(t, auth, 'ticket.note_added', id, { kind: body.data.kind });
    });
    return c.body(null, 201);
  });

  /** Authors edit their own comments and notes. */
  app.patch('/:id/notes/:noteId', async (c) => {
    const auth = requireAuth(c);
    const body = editNoteSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest('Write something first.');
    await tx(deps, auth, async (t) => {
      const [n] = await t
        .select()
        .from(ticketNotes)
        .where(
          and(
            eq(ticketNotes.id, c.req.param('noteId')),
            eq(ticketNotes.ticketId, c.req.param('id')),
          ),
        )
        .limit(1);
      if (!n || n.kind === 'state_change') throw notFound('Comment');
      if (n.authorId !== auth.userId) throw forbidden('You can only edit what you wrote.');
      await t
        .update(ticketNotes)
        .set({ body: body.data.body, editedAt: sql`now()` })
        .where(eq(ticketNotes.id, n.id));
      await audit(t, auth, 'ticket.note_edited', n.ticketId, { noteId: n.id, kind: n.kind });
    });
    return c.body(null, 204);
  });

  /** Authors delete their own; admins and heads can remove any shared comment. */
  app.delete('/:id/notes/:noteId', async (c) => {
    const auth = requireAuth(c);
    await tx(deps, auth, async (t) => {
      const [n] = await t
        .select()
        .from(ticketNotes)
        .where(
          and(
            eq(ticketNotes.id, c.req.param('noteId')),
            eq(ticketNotes.ticketId, c.req.param('id')),
          ),
        )
        .limit(1);
      if (!n || n.kind === 'state_change') throw notFound('Comment');
      if (n.authorId !== auth.userId && !canManageTeam(auth.role))
        throw forbidden('You can only delete what you wrote.');
      await t.delete(ticketNotes).where(eq(ticketNotes.id, n.id));
      await audit(t, auth, 'ticket.note_deleted', n.ticketId, { noteId: n.id, kind: n.kind });
    });
    return c.body(null, 204);
  });

  app.post('/:id/attachments', async (c) => {
    const auth = requireAuth(c);
    const id = c.req.param('id');
    const form = await c.req.parseBody().catch(() => null);
    const file = form?.['file'];
    if (!(file instanceof File)) throw badRequest('Choose a file.');
    if (file.size > MAX_UPLOAD_BYTES)
      throw new ApiError(413, 'TOO_LARGE', 'Files can be up to 20 MB.');
    if (!ALLOWED_TYPES[file.type])
      throw new ApiError(415, 'UNSUPPORTED_TYPE', 'That file type is not allowed.');
    const data = new Uint8Array(await file.arrayBuffer());
    const attId = randomUUID();
    const storageKey = `${auth.orgId}/${attId}`;
    await tx(deps, auth, async (t) => {
      await loadTicket(t, id);
      await deps.storage.put(storageKey, data);
      await t.insert(attachments).values({
        id: attId,
        orgId: auth.orgId,
        ticketId: id,
        fileName: safeFileName(file.name),
        contentType: file.type,
        size: data.byteLength,
        sha256: sha256(Buffer.from(data)),
        storageKey,
        uploadedBy: auth.userId,
      });
      await audit(t, auth, 'attachment.uploaded', id, {
        attachmentId: attId,
        size: data.byteLength,
        type: file.type,
      });
    });
    return c.json({ id: attId }, 201);
  });

  app.get('/attachments/:attId', async (c) => {
    const auth = requireAuth(c);
    const [att] = await tx(deps, auth, (t) =>
      t
        .select()
        .from(attachments)
        .where(eq(attachments.id, c.req.param('attId')))
        .limit(1),
    );
    if (!att) throw notFound('File');
    const stream = await deps.storage.get(att.storageKey);
    return new Response(stream, {
      headers: {
        'content-type': att.contentType,
        'content-length': String(att.size),
        'content-disposition': `attachment; filename="${safeFileName(att.fileName)}"`,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
      },
    });
  });

  app.delete('/attachments/:attId', async (c) => {
    const auth = requireAuth(c);
    const attId = c.req.param('attId');
    await tx(deps, auth, async (t) => {
      const [att] = await t.select().from(attachments).where(eq(attachments.id, attId)).limit(1);
      if (!att) throw notFound('File');
      if (att.uploadedBy !== auth.userId && !canManageTeam(auth.role)) throw forbidden();
      await t.delete(attachments).where(eq(attachments.id, attId));
      await deps.storage.remove(att.storageKey);
      await audit(t, auth, 'attachment.deleted', att.ticketId, { attachmentId: attId });
    });
    return c.body(null, 204);
  });

  return app;
}
