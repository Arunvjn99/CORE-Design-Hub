import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthConfig } from '@hub/contracts';
import { api, ApiError } from './api';

/** Same sign-in as CORE AI Studio: Supabase checks the password, our API issues its own session. */
function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

let client: SupabaseClient | null = null;
let clientKey = '';

/** Loaded on demand so the Supabase library stays out of the main bundle. */
export async function getSupabase(config: AuthConfig): Promise<SupabaseClient> {
  if (!config.supabase) throw new Error('Supabase sign-in is not configured');
  const key = `${config.supabase.url}|${config.supabase.publishableKey}`;
  if (client && clientKey === key) return client;
  const { createClient } = await import('@supabase/supabase-js');
  client = createClient(config.supabase.url, config.supabase.publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: true,
      flowType: 'implicit',
      storage: memoryStorage(),
    },
  });
  clientKey = key;
  return client;
}

export async function signInWithPassword(
  config: AuthConfig,
  email: string,
  password: string,
): Promise<void> {
  const supabase = await getSupabase(config);
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  try {
    await api('POST', '/api/v1/auth/supabase/session', { accessToken: data.session.access_token });
  } finally {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
  }
}

export async function sendPasswordReset(config: AuthConfig, email: string): Promise<void> {
  const { error } = await (
    await getSupabase(config)
  ).auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
  if (error) throw error;
}

export async function updatePassword(config: AuthConfig, password: string): Promise<void> {
  const supabase = await getSupabase(config);
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
  await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
}

/** Plain-language messages; never shows raw server text. */
export function authErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'EMAIL_NOT_ALLOWED')
      return 'Your email is not allowed to use the Hub. Ask an admin to add you.';
    if (error.code === 'EMAIL_UNCONFIRMED')
      return 'Your email is not confirmed yet. Open the link we emailed you, then sign in.';
    if (error.code === 'RATE_LIMITED') return 'Too many attempts. Wait a minute and try again.';
    if (error.status === 503) return 'Sign-in is unavailable right now. Try again shortly.';
    return 'Sign-in failed. Please try again.';
  }
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (code === 'invalid_credentials') return 'Wrong email or password.';
  if (code === 'email_not_confirmed')
    return 'Your email is not confirmed yet. Open the link we emailed you, then sign in.';
  if (code === 'weak_password') return 'That password is too weak. Use at least 8 characters.';
  if (code.startsWith('over_')) return 'Too many attempts. Wait a minute and try again.';
  return 'Something went wrong. Please try again.';
}
