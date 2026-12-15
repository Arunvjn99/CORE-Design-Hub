import { type AiAnswer, aiAskSchema, HUB_STATE_LABEL, type HubState } from '@hub/contracts';
import { and, desc, eq, gte, ilike, lte, ne, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, type AuthInfo, audit, requireAuth, tx } from '../context';
import type { Tx } from '../db/client';
import { figmaItems, integrationSettings, leaves, ticketNotes, tickets, users } from '../db/schema';
import { GUARD, GroqError, dataBlock, groqChatAuto } from '../integrations/groq';
import { decryptSecret } from '../lib/crypto';
import { ApiError, badRequest, notFound } from '../lib/errors';

const escapeLike = (q: string) => `%${q.replace(/[%_\\]/g, '\\$&')}%`;
const STOP = new Set(
  'the a an and or of to in on for is are was who what which how many much me my our we with by at it this that show tell give list find any all do does did has have'.split(
    ' ',
  ),
);
/** Keywords of a question, for the database search that feeds the answer. */
export function keywords(question: string): string[] {
  return [
    ...new Set(
      question
        .toLowerCase()
        .split(/[^\p{L}\p{N}#]+/u)
        .filter((w) => w.length > 2 && !STOP.has(w)),
    ),
  ].slice(0, 6);
}

/** 20 AI calls a minute per person. */
const hits = new Map<string, { n: number; reset: number }>();
function limit(userId: string) {
  const now = Date.now();
  const e = hits.get(userId);
  if (!e || e.reset < now) hits.set(userId, { n: 1, reset: now + 60_000 });
  else if (++e.n > 20)
    throw new ApiError(429, 'RATE_LIMITED', 'Too many AI requests. Wait a minute.');
}

export function aiRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  const key = deps.config.HUB_ENCRYPTION_KEY;

  async function groqFor(t: Tx) {
    const [s] = await t.select().from(integrationSettings).limit(1);
    if (!s?.groqKeyEnc)
      throw badRequest(
        'AI is not set up yet. Ask an admin to add a Groq API key in Settings.',
        'AI_OFF',
      );
    return { apiKey: decryptSecret(s.groqKeyEnc, key), model: s.groqModel };
  }

  async function ask(
    auth: AuthInfo,
    apiKey: string,
    model: string | null,
    system: string,
    data: string,
  ) {
    limit(auth.userId);
    try {
      const out = await groqChatAuto(
        apiKey,
        model,
        [
          { role: 'system', content: `${system}\n${GUARD}` },
          { role: 'user', content: dataBlock(data) },
        ],
        deps.fetchFn,
        600,
        // Groq retired the saved model (or none was saved): remember the one picked automatically.
        (picked) =>
          tx(deps, auth, async (t) => {
            await t
              .update(integrationSettings)
              .set({ groqModel: picked, updatedAt: sql`now()` })
              .where(eq(integrationSettings.orgId, auth.orgId));
            await audit(t, auth, 'settings.groq_model_picked', null, {
              model: picked,
              from: model,
            });
          }),
      );
      return out.text;
    } catch (error) {
      if (error instanceof GroqError) throw new ApiError(502, 'AI_FAILED', error.message);
      throw error;
    }
  }

  /** Summary of one task: where it stands, blockers, next steps (shared comments only). */
  app.post('/tickets/:id/summary', async (c) => {
    const auth = requireAuth(c);
    const id = c.req.param('id');
    const { cfg, text } = await tx(deps, auth, async (t) => {
      const cfg = await groqFor(t);
      const [row] = await t
        .select({ tk: tickets, assignee: users.name })
        .from(tickets)
        .leftJoin(users, eq(users.id, tickets.assigneeId))
        .where(eq(tickets.id, id))
        .limit(1);
      if (!row) throw notFound('Task');
      const notes = await t
        .select({ n: ticketNotes, author: users.name })
        .from(ticketNotes)
        .innerJoin(users, eq(users.id, ticketNotes.authorId))
        .where(and(eq(ticketNotes.ticketId, id), eq(ticketNotes.private, false)))
        .orderBy(desc(ticketNotes.createdAt))
        .limit(40);
      const tk = row.tk;
      const lines = [
        `Title: ${tk.title}`,
        `State: ${HUB_STATE_LABEL[tk.hubState as HubState]}; Azure state: ${tk.adoState ?? '-'}`,
        `Assignee: ${row.assignee ?? 'nobody'}; Due: ${tk.dueDate ?? 'no date'}; Priority: ${tk.priority ?? '-'}`,
        `Description: ${(tk.description ?? '').slice(0, 5000)}`,
        'Comments (newest first):',
        ...notes.map(
          ({ n, author }) =>
            `- ${n.createdAt.slice(0, 10)} ${author} [${n.kind}${n.remindOn ? ` due ${n.remindOn}` : ''}]: ${n.body.slice(0, 800)}`,
        ),
      ];
      return { cfg, text: lines.join('\n') };
    });
    const summary = await ask(
      auth,
      cfg.apiKey,
      cfg.model,
      'You summarise one design task for a busy design team. Reply with at most 5 short bullet points: where it stands, what is blocking it (if anything), and the next step. No preamble.',
      text,
    );
    await tx(deps, auth, (t) => audit(t, auth, 'ai.ticket_summary', id, { model: cfg.model }));
    return c.json({ summary });
  });

  /** "Who is free next week?", "Which tasks are blocked?" — answered from Hub data only. */
  app.post('/ask', async (c) => {
    const auth = requireAuth(c);
    const body = aiAskSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest('Type a question.');
    const question = body.data.question;
    const today = deps.today();
    const words = keywords(question);
    const { cfg, data, sources } = await tx(deps, auth, async (t) => {
      const cfg = await groqFor(t);
      const likeAny = (...cols: Parameters<typeof ilike>[0][]) =>
        words.length
          ? or(...words.flatMap((w) => cols.map((col) => ilike(col, escapeLike(w)))))
          : undefined;
      const tks = await t
        .select({ tk: tickets, assignee: users.name })
        .from(tickets)
        .leftJoin(users, eq(users.id, tickets.assigneeId))
        .where(
          words.length ? likeAny(tickets.title, tickets.description) : ne(tickets.hubState, 'done'),
        )
        .orderBy(desc(tickets.updatedAt))
        .limit(25);
      const team = await t
        .select({ id: users.id, name: users.name, title: users.title, role: users.role })
        .from(users)
        .where(eq(users.active, true));
      const load = await t
        .select({ id: tickets.assigneeId, n: sql<number>`count(*)::int` })
        .from(tickets)
        .where(ne(tickets.hubState, 'done'))
        .groupBy(tickets.assigneeId);
      const loadBy = new Map(load.map((l) => [l.id, l.n]));
      const away = await t
        .select({
          name: users.name,
          kind: leaves.kind,
          from: leaves.startDate,
          to: leaves.endDate,
          status: leaves.status,
        })
        .from(leaves)
        .innerJoin(users, eq(users.id, leaves.userId))
        .where(
          and(
            or(eq(leaves.status, 'approved'), eq(leaves.status, 'pending')),
            lte(leaves.startDate, sql`(${today}::date + 30)`),
            gte(leaves.endDate, today),
          ),
        );
      const figma = words.length
        ? await t
            .select({
              name: figmaItems.name,
              path: figmaItems.path,
              kind: figmaItems.kind,
              id: figmaItems.id,
            })
            .from(figmaItems)
            .where(likeAny(figmaItems.name, figmaItems.path))
            .limit(15)
        : [];
      const lines = [
        `Today: ${today}`,
        'Team (name, title, role, open tasks):',
        ...team.map(
          (p) => `- ${p.name}; ${p.title ?? '-'}; ${p.role}; ${loadBy.get(p.id) ?? 0} open`,
        ),
        'Leave and work-from-home in the next 30 days:',
        ...(away.length
          ? away.map((a) => `- ${a.name}: ${a.kind} ${a.from} to ${a.to} (${a.status})`)
          : ['- none']),
        'Tasks:',
        ...tks.map(
          ({ tk, assignee }) =>
            `- ${tk.adoId ? `#${tk.adoId} ` : ''}${tk.title} | ${HUB_STATE_LABEL[tk.hubState as HubState]} | ${assignee ?? 'unassigned'} | due ${tk.dueDate ?? '-'}`,
        ),
        'Figma:',
        ...figma.map((f) => `- ${f.kind}: ${f.path || f.name}`),
      ];
      const sources: AiAnswer['sources'] = [
        ...tks
          .slice(0, 8)
          .map(({ tk }) => ({ kind: 'ticket' as const, label: tk.title, id: tk.id })),
        ...figma
          .slice(0, 5)
          .map((f) => ({ kind: 'figma' as const, label: f.path || f.name, id: f.id })),
      ];
      return { cfg, data: lines.join('\n'), sources };
    });
    const answer = await ask(
      auth,
      cfg.apiKey,
      cfg.model,
      `You answer questions from a design team about its tasks, people, leave and Figma files, using only the data given. The question is: "${question.replaceAll('"', "'")}". Keep it under 120 words; use bullets for lists.`,
      data,
    );
    await tx(deps, auth, (t) => audit(t, auth, 'ai.ask', null, { model: cfg.model, words }));
    return c.json({ answer, sources } satisfies AiAnswer);
  });

  return app;
}
