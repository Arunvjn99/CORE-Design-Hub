import { timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie } from 'hono/cookie';
import { requestId } from 'hono/request-id';
import { secureHeaders } from 'hono/secure-headers';
import { ZodError } from 'zod';
import type { AppDeps, AppEnv } from './context';
import { ApiError } from './lib/errors';
import { MAX_UPLOAD_BYTES } from './lib/storage';
import { aiRoutes } from './routes/ai';
import { analyticsRoutes } from './routes/analytics';
import { insightsRoutes } from './routes/insights';
import { pulseRoutes } from './routes/pulse';
import { authRoutes, loadAuth, SESSION_COOKIE } from './routes/auth';
import { dashboardRoutes } from './routes/dashboard';
import { integrationRoutes } from './routes/integrations';
import { leaveRoutes } from './routes/leave';
import { auditRoutes, hookRoutes, searchRoutes } from './routes/misc';
import { peopleRoutes } from './routes/people';
import { ticketRoutes } from './routes/tickets';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Writes that happen before a session exists, or that authenticate another way. */
const CSRF_EXEMPT = [/^\/api\/v1\/auth\/(supabase|dev)\/session$/, /^\/api\/v1\/hooks\//];

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.use('*', requestId({ limitLength: 64 }));
  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      crossOriginResourcePolicy: 'same-origin',
      referrerPolicy: 'no-referrer',
    }),
  );
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_UPLOAD_BYTES + 1024 * 1024,
      onError: () => {
        throw new ApiError(413, 'TOO_LARGE', 'Request too large.');
      },
    }),
  );

  app.use('/api/*', async (c, next) => {
    c.set('auth', await loadAuth(deps, getCookie(c, SESSION_COOKIE)));
    if (!SAFE.has(c.req.method) && !CSRF_EXEMPT.some((r) => r.test(c.req.path))) {
      const auth = c.get('auth');
      const header = c.req.header('x-csrf-token') ?? '';
      if (auth && !same(header, auth.csrfToken))
        throw new ApiError(403, 'CSRF', 'Your session expired. Reload the page.');
    }
    const started = Date.now();
    await next();
    deps.log.info(
      {
        reqId: c.get('requestId'),
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        ms: Date.now() - started,
        user: c.get('auth')?.userId,
      },
      'request',
    );
  });

  app.get('/api/health', async (c) => {
    await deps.db.execute(sql`select 1`);
    const storage = await deps.storage.ready();
    return c.json({ ok: true, storage });
  });

  const v1 = new Hono<AppEnv>();
  v1.route('/auth', authRoutes(deps));
  v1.route('/people', peopleRoutes(deps));
  v1.route('/tickets', ticketRoutes(deps));
  v1.route('/leave', leaveRoutes(deps));
  v1.route('/integrations', integrationRoutes(deps));
  v1.route('/dashboard', dashboardRoutes(deps));
  v1.route('/search', searchRoutes(deps));
  v1.route('/ai', aiRoutes(deps));
  v1.route('/analytics', analyticsRoutes(deps));
  v1.route('/insights', insightsRoutes(deps));
  v1.route('/pulse', pulseRoutes(deps));
  v1.route('/audit', auditRoutes(deps));
  v1.route('/hooks', hookRoutes(deps));
  app.route('/api/v1', v1);

  app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404));

  app.onError((err, c) => {
    const reqId = c.get('requestId');
    if (err instanceof ApiError)
      return c.json(
        { error: { code: err.code, message: err.message, requestId: reqId } },
        err.status,
      );
    if (err instanceof ZodError)
      return c.json(
        { error: { code: 'BAD_REQUEST', message: 'Check the fields.', requestId: reqId } },
        400,
      );
    deps.log.error({ err, reqId, path: c.req.path }, 'unhandled error');
    return c.json(
      { error: { code: 'INTERNAL', message: 'Something went wrong.', requestId: reqId } },
      500,
    );
  });

  return app;
}
