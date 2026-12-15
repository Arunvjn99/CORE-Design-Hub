import {
  authConfigSchema,
  devSignInBodySchema,
  type Session,
  supabaseSessionBodySchema,
} from '@hub/contracts';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { type AppDeps, type AppEnv, type AuthInfo, audit, requireAuth } from '../context';
import { withOrg, withSessionHash } from '../db/client';
import { integrationSettings, orgs, sessions, users } from '../db/schema';
import { randomToken, sha256 } from '../lib/crypto';
import { ApiError, badRequest, forbidden } from '../lib/errors';
import { rateLimit } from '../lib/rate-limit';
import { SupabaseAuthError, verifySupabaseToken, type VerifiedIdentity } from '../lib/supabase';
import type { Role } from '@hub/contracts';

export const SESSION_COOKIE = 'hub_session';
const SESSION_DAYS = 7;

/** Resolves the cookie to a signed-in user (or undefined). Used by the global middleware. */
export async function loadAuth(
  deps: AppDeps,
  cookie: string | undefined,
): Promise<AuthInfo | undefined> {
  if (!cookie || cookie.length > 200) return undefined;
  const hash = sha256(cookie);
  const session = await withSessionHash(deps.db, hash, (t) =>
    t
      .select()
      .from(sessions)
      .where(and(eq(sessions.id, hash), gt(sessions.expiresAt, sql`now()`)))
      .limit(1),
  );
  const s = session[0];
  if (!s) return undefined;
  return withOrg(deps.db, s.orgId, async (t) => {
    const [u] = await t.select().from(users).where(eq(users.id, s.userId)).limit(1);
    if (!u || !u.active) return undefined;
    const stale = !u.lastSeenAt || Date.now() - Date.parse(u.lastSeenAt) > 10 * 60_000;
    if (stale)
      await t
        .update(users)
        .set({ lastSeenAt: sql`now()` })
        .where(eq(users.id, u.id));
    return {
      userId: u.id,
      orgId: s.orgId,
      role: u.role as Role,
      name: u.name,
      email: u.email,
      csrfToken: s.csrfToken,
      sessionHash: hash,
    };
  });
}

async function ensureOrg(deps: AppDeps): Promise<string> {
  return deps.db.transaction(async (t) => {
    const [existing] = await t
      .select({ id: orgs.id })
      .from(orgs)
      .orderBy(asc(orgs.createdAt))
      .limit(1);
    if (existing) return existing.id;
    const [created] = await t
      .insert(orgs)
      .values({ name: deps.config.ORG_NAME })
      .returning({ id: orgs.id });
    if (!created) throw new Error('Could not create the org');
    return created.id;
  });
}

async function startSession(
  deps: AppDeps,
  identity: VerifiedIdentity,
): Promise<{ token: string; auth: AuthInfo }> {
  const orgId = await ensureOrg(deps);
  return withOrg(deps.db, orgId, async (t) => {
    const [found] = await t.select().from(users).where(eq(users.email, identity.email)).limit(1);
    let user = found;
    if (!user && !identity.allowedByConfig)
      throw new ApiError(
        403,
        'EMAIL_NOT_ALLOWED',
        'You are not in the Hub team yet. Ask an admin or your design head to add you on the Team page.',
      );
    if (
      user?.externalId &&
      user.externalId !== identity.externalId &&
      !user.externalId.startsWith('dev:')
    )
      throw forbidden('This email belongs to another sign-in account. Ask an admin.');
    if (!user) {
      const role: Role = deps.config.BOOTSTRAP_ADMIN_EMAILS.includes(identity.email)
        ? 'admin'
        : 'member';
      [user] = await t
        .insert(users)
        .values({
          orgId,
          email: identity.email,
          name: identity.name,
          role,
          externalId: identity.externalId,
          lastSeenAt: sql`now()`,
        })
        .returning();
      if (!user) throw new Error('Could not create the user');
      await t.insert(integrationSettings).values({ orgId }).onConflictDoNothing();
      await audit(t, { orgId, userId: user.id }, 'user.joined', user.email, { role });
    } else {
      if (!user.active) throw forbidden('Your Hub account is turned off. Ask an admin.');
      await t
        .update(users)
        .set({ externalId: identity.externalId, lastSeenAt: sql`now()` })
        .where(eq(users.id, user.id));
    }
    const token = randomToken();
    const csrfToken = randomToken(24);
    const hash = sha256(token);
    await t.insert(sessions).values({
      id: hash,
      orgId,
      userId: user.id,
      csrfToken,
      expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString(),
    });
    await audit(t, { orgId, userId: user.id }, 'auth.sign_in', null);
    return {
      token,
      auth: {
        userId: user.id,
        orgId,
        role: user.role as Role,
        name: user.name,
        email: user.email,
        csrfToken,
        sessionHash: hash,
      },
    };
  });
}

export async function sessionView(deps: AppDeps, auth: AuthInfo): Promise<Session> {
  return withOrg(deps.db, auth.orgId, async (t) => {
    const [u] = await t.select().from(users).where(eq(users.id, auth.userId)).limit(1);
    const [s] = await t
      .select()
      .from(integrationSettings)
      .where(eq(integrationSettings.orgId, auth.orgId))
      .limit(1);
    return {
      user: {
        id: auth.userId,
        name: auth.name,
        email: auth.email,
        role: auth.role,
        title: u?.title ?? null,
      },
      csrfToken: auth.csrfToken,
      apps: { aiStudioUrl: s?.aiStudioUrl ?? null, pixelUrl: s?.pixelUrl ?? null },
    };
  });
}

export function authRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  const secure = deps.config.APP_ORIGIN.startsWith('https://');
  const setSession = (c: Parameters<typeof setCookie>[0], token: string) =>
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_DAYS * 86_400,
    });
  const limiter = rateLimit({ windowMs: 60_000, max: 20 });

  app.get('/config', (c) =>
    c.json(
      authConfigSchema.parse({
        mode: deps.config.AUTH_MODE,
        supabase:
          deps.config.AUTH_MODE === 'supabase' &&
          deps.config.SUPABASE_URL &&
          deps.config.SUPABASE_PUBLISHABLE_KEY
            ? {
                url: deps.config.SUPABASE_URL,
                publishableKey: deps.config.SUPABASE_PUBLISHABLE_KEY,
              }
            : null,
      }),
    ),
  );

  app.post('/supabase/session', limiter, async (c) => {
    if (deps.config.AUTH_MODE !== 'supabase') throw badRequest('Supabase sign-in is off.');
    const body = supabaseSessionBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest('Missing access token.');
    let identity: VerifiedIdentity;
    try {
      identity = await verifySupabaseToken(deps.config, body.data.accessToken, deps.fetchFn);
    } catch (error) {
      if (error instanceof SupabaseAuthError) {
        if (error.reason === 'not_allowed')
          throw new ApiError(403, 'EMAIL_NOT_ALLOWED', 'Your email is not allowed to use the Hub.');
        if (error.reason === 'email_unconfirmed')
          throw new ApiError(403, 'EMAIL_UNCONFIRMED', 'Confirm your email first.');
        if (error.reason === 'upstream_unavailable')
          throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Sign-in is unavailable.');
        throw new ApiError(401, 'INVALID_TOKEN', 'Sign-in failed.');
      }
      throw error;
    }
    const { token, auth } = await startSession(deps, identity);
    setSession(c, token);
    return c.json(await sessionView(deps, auth));
  });

  app.post('/dev/session', limiter, async (c) => {
    if (deps.config.AUTH_MODE !== 'dev' || deps.config.NODE_ENV === 'production')
      throw forbidden('Dev sign-in is off.');
    const body = devSignInBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw badRequest('Enter a name and email.');
    const { token, auth } = await startSession(deps, {
      externalId: `dev:${body.data.email}`,
      allowedByConfig: true,
      email: body.data.email.toLowerCase(),
      name: body.data.name,
    });
    setSession(c, token);
    return c.json(await sessionView(deps, auth));
  });

  app.get('/session', async (c) => c.json(await sessionView(deps, requireAuth(c))));

  app.post('/logout', async (c) => {
    const auth = c.get('auth');
    if (auth) {
      await withOrg(deps.db, auth.orgId, async (t) => {
        await t.delete(sessions).where(eq(sessions.id, auth.sessionHash));
        await audit(t, auth, 'auth.sign_out', null);
      });
    }
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.body(null, 204);
  });

  return app;
}

export { getCookie };
