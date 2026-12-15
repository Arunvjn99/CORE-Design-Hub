import type { Role } from '@hub/contracts';
import type { Context } from 'hono';
import type { Logger } from 'pino';
import type { Config } from './config';
import type { Db, Tx } from './db/client';
import { withOrg } from './db/client';
import { auditLog } from './db/schema';
import type { FetchLike } from './integrations/azure';
import { forbidden, unauthorized } from './lib/errors';
import type { Storage } from './lib/storage';

export interface AppDeps {
  config: Config;
  db: Db;
  log: Logger;
  storage: Storage;
  fetchFn: FetchLike;
  /** Today's date (YYYY-MM-DD); injectable for tests. */
  today: () => string;
}

export interface AuthInfo {
  userId: string;
  orgId: string;
  role: Role;
  name: string;
  email: string;
  csrfToken: string;
  sessionHash: string;
}

export type AppEnv = { Variables: { requestId: string; auth: AuthInfo | undefined } };
export type Ctx = Context<AppEnv>;

export function requireAuth(c: Ctx): AuthInfo {
  const auth = c.get('auth');
  if (!auth) throw unauthorized();
  return auth;
}

export function requireRole(c: Ctx, ...roles: Role[]): AuthInfo {
  const auth = requireAuth(c);
  if (!roles.includes(auth.role)) throw forbidden();
  return auth;
}

/** Org-scoped transaction for the signed-in user. */
export function tx<T>(deps: AppDeps, auth: AuthInfo, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withOrg(deps.db, auth.orgId, fn, auth.userId);
}

export async function audit(
  t: Tx,
  auth: { orgId: string; userId: string | null },
  action: string,
  target: string | null,
  details: Record<string, unknown> = {},
): Promise<void> {
  await t
    .insert(auditLog)
    .values({ orgId: auth.orgId, actorId: auth.userId, action, target, details });
}

export const todayUtc = (): string => new Date().toISOString().slice(0, 10);
