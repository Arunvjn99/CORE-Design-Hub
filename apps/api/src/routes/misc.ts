import { type AuditEntry, figmaLink, type Role, type SearchResult } from '@hub/contracts';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, requireAuth, requireRole, tx } from '../context';
import { withOrg } from '../db/client';
import { auditLog, figmaItems, integrationSettings, tickets, users } from '../db/schema';
import { workItemIdFromHook } from '../integrations/azure';
import { decryptSecret } from '../lib/crypto';
import { ApiError } from '../lib/errors';
import { selectTickets, toTicket } from '../lib/mappers';
import { rateLimit } from '../lib/rate-limit';
import { syncAzure } from '../services/sync';
import { timingSafeEqual } from 'node:crypto';

const escapeLike = (q: string) => `%${q.replace(/[%_\\]/g, '\\$&')}%`;

export function searchRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  app.get('/', async (c) => {
    const auth = requireAuth(c);
    const q = (c.req.query('q') ?? '').trim().slice(0, 200);
    if (q.length < 2)
      return c.json({ tickets: [], people: [], figma: [], apps: [] } satisfies SearchResult);
    const like = escapeLike(q);
    const asId = Number(q.replace(/^#|^AB#/i, ''));
    const today = deps.today();
    const result = await tx(deps, auth, async (t): Promise<SearchResult> => {
      const ticketRows = await selectTickets(t)
        .where(
          or(
            ilike(tickets.title, like),
            Number.isInteger(asId) && asId > 0 ? eq(tickets.adoId, asId) : undefined,
          ),
        )
        .orderBy(desc(tickets.updatedAt))
        .limit(10);
      const people = await t
        .select({ id: users.id, name: users.name, title: users.title, role: users.role })
        .from(users)
        .where(
          and(
            eq(users.active, true),
            or(ilike(users.name, like), ilike(users.email, like), ilike(users.title, like)),
          ),
        )
        .limit(8);
      const figma = await t
        .select()
        .from(figmaItems)
        .where(or(ilike(figmaItems.name, like), ilike(figmaItems.path, like)))
        .orderBy(
          sql`case ${figmaItems.kind} when 'frame' then 0 when 'page' then 1 else 2 end`,
          desc(figmaItems.lastModified),
        )
        .limit(15);
      const [s] = await t.select().from(integrationSettings).limit(1);
      const apps = [
        { name: 'CORE AI Studio', url: s?.aiStudioUrl ?? '' },
        { name: 'Core Pixel', url: s?.pixelUrl ?? '' },
      ].filter((a) => a.url && a.name.toLowerCase().includes(q.toLowerCase()));
      return {
        tickets: ticketRows.map((r) => toTicket(r, today)),
        people: people.map((p) => ({ ...p, role: p.role as Role })),
        figma: figma.map((f) => ({
          kind: f.kind as 'file' | 'page' | 'frame',
          name: f.name,
          path: f.path,
          url: figmaLink(f.fileKey, f.nodeId || null),
          thumbnailUrl: f.thumbnailUrl,
          lastModified: f.lastModified,
        })),
        apps,
      };
    });
    return c.json(result);
  });
  return app;
}

export function auditRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  app.get('/', async (c) => {
    const auth = requireRole(c, 'admin', 'head');
    const rows = await tx(deps, auth, (t) =>
      t
        .select({ a: auditLog, name: users.name })
        .from(auditLog)
        .leftJoin(users, eq(users.id, auditLog.actorId))
        .orderBy(desc(auditLog.createdAt))
        .limit(200),
    );
    return c.json(
      rows.map(({ a, name }): AuditEntry => ({
        id: a.id,
        actor: a.actorId && name ? { id: a.actorId, name } : null,
        action: a.action,
        target: a.target,
        details: a.details,
        createdAt: a.createdAt,
      })),
    );
  });
  return app;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Azure DevOps service hook (Basic auth hub:<secret>) → refreshes that one work item. */
export function hookRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  app.post('/azure/:orgId', rateLimit({ windowMs: 60_000, max: 120 }), async (c) => {
    const orgId = c.req.param('orgId');
    if (!UUID.test(orgId)) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const header = c.req.header('authorization') ?? '';
    const given = header.startsWith('Basic ')
      ? Buffer.from(header.slice(6), 'base64').toString('utf8')
      : '';
    const stored = await withOrg(deps.db, orgId, async (t) => {
      const [s] = await t
        .select()
        .from(integrationSettings)
        .where(eq(integrationSettings.orgId, orgId))
        .limit(1);
      return s?.azureWebhookSecretEnc
        ? decryptSecret(s.azureWebhookSecretEnc, deps.config.HUB_ENCRYPTION_KEY)
        : null;
    });
    const expected = Buffer.from(`hub:${stored ?? ''}`);
    const actual = Buffer.from(given);
    if (!stored || expected.length !== actual.length || !timingSafeEqual(expected, actual))
      throw new ApiError(401, 'UNAUTHENTICATED', 'Bad webhook credentials.');
    const id = workItemIdFromHook(await c.req.json().catch(() => null));
    if (!id) return c.json({ ok: true, ignored: true });
    syncAzure(deps, orgId, null, [id]).catch((error: unknown) =>
      deps.log.warn({ err: error, id }, 'webhook refresh failed'),
    );
    return c.json({ ok: true });
  });
  return app;
}
