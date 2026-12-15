import { z } from 'zod';
import type { Config } from '../config';
import type { FetchLike } from '../integrations/azure';

/** Verifies a Supabase access token by asking Supabase Auth itself (same approach as CORE AI Studio). */
export type SupabaseFailure =
  'invalid_token' | 'email_unconfirmed' | 'not_allowed' | 'upstream_unavailable';

export class SupabaseAuthError extends Error {
  constructor(readonly reason: SupabaseFailure) {
    super(reason);
  }
}

const userSchema = z.object({
  id: z.uuid(),
  aud: z.string(),
  email: z.string().min(3).max(320).nullish(),
  email_confirmed_at: z.string().nullish(),
  confirmed_at: z.string().nullish(),
  banned_until: z.string().nullish(),
  user_metadata: z.record(z.string(), z.unknown()).nullish(),
});

export interface VerifiedIdentity {
  externalId: string;
  email: string;
  name: string;
  /** True when the env allow-list admits the email; otherwise the person must be added on the Team page. */
  allowedByConfig: boolean;
}

export function isAllowedEmail(
  config: Pick<Config, 'AUTH_ALLOWED_EMAILS' | 'AUTH_ALLOWED_EMAIL_DOMAINS'>,
  email: string,
): boolean {
  const lower = email.toLowerCase();
  if (config.AUTH_ALLOWED_EMAILS.includes(lower)) return true;
  const domain = lower.slice(lower.lastIndexOf('@') + 1);
  return config.AUTH_ALLOWED_EMAIL_DOMAINS.map((d) => d.replace(/^@/, '')).includes(domain);
}

export async function verifySupabaseToken(
  config: Config,
  accessToken: string,
  fetchFn: FetchLike = fetch,
): Promise<VerifiedIdentity> {
  if (!config.SUPABASE_URL || !config.SUPABASE_PUBLISHABLE_KEY)
    throw new SupabaseAuthError('upstream_unavailable');
  let res: Response;
  try {
    res = await fetchFn(new URL('/auth/v1/user', config.SUPABASE_URL).toString(), {
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        apikey: config.SUPABASE_PUBLISHABLE_KEY,
        authorization: `Bearer ${accessToken}`,
        accept: 'application/json',
      },
    });
  } catch {
    throw new SupabaseAuthError('upstream_unavailable');
  }
  if ([401, 403, 404].includes(res.status)) throw new SupabaseAuthError('invalid_token');
  if (!res.ok) throw new SupabaseAuthError('upstream_unavailable');
  const parsed = userSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success || parsed.data.aud !== 'authenticated')
    throw new SupabaseAuthError('invalid_token');
  const user = parsed.data;
  const email = user.email?.trim().toLowerCase();
  if (!email) throw new SupabaseAuthError('invalid_token');
  if (user.banned_until && Date.parse(user.banned_until) > Date.now())
    throw new SupabaseAuthError('not_allowed');
  if (!user.email_confirmed_at && !user.confirmed_at)
    throw new SupabaseAuthError('email_unconfirmed');
  const meta = user.user_metadata ?? {};
  const named = [meta['full_name'], meta['name']].find(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  );
  return {
    externalId: user.id,
    email,
    name: (named ?? email.split('@')[0] ?? 'User').trim().slice(0, 120),
    allowedByConfig: isAllowedEmail(config, email) || config.BOOTSTRAP_ADMIN_EMAILS.includes(email),
  };
}
