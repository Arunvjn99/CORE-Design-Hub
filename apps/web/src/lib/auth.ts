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
  // The Supabase session is kept (and refreshed) so the Hub can sign you straight into
  // CORE AI Studio and Core Pixel: same account, one sign-in.
  client = createClient(config.supabase.url, config.supabase.publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'implicit',
      storageKey: 'core-hub-auth',
      storage: typeof window !== 'undefined' ? window.localStorage : memoryStorage(),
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
  } catch (caught) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    throw caught;
  }
}

/** Ends the kept Supabase session too (on Hub sign-out). */
export async function forgetSupabase(): Promise<void> {
  try {
    const config = await api<AuthConfig>('GET', '/api/v1/auth/config');
    if (config.supabase) await (await getSupabase(config)).auth.signOut({ scope: 'local' });
  } catch {
    /* nothing kept */
  }
  window.localStorage.removeItem('core-hub-auth');
}

/**
 * Link to another CORE app that signs you in there: a fresh access token rides in the URL
 * fragment (never sent to any server, and the app removes it from the address bar at once).
 * Without a kept session the plain link is returned and the app asks you to sign in.
 */
export async function signedInLink(url: string): Promise<string> {
  try {
    const config = await api<AuthConfig>('GET', '/api/v1/auth/config');
    if (!config.supabase) return url;
    const supabase = await getSupabase(config);
    let { data } = await supabase.auth.getSession();
    const expiresAt = data.session?.expires_at ?? 0;
    if (data.session && expiresAt * 1000 - Date.now() < 5 * 60_000)
      data = (await supabase.auth.refreshSession()).data as typeof data;
    const token = data.session?.access_token;
    if (!token) return url;
    const target = new URL(url);
    target.hash = `hub_sso=${encodeURIComponent(token)}`;
    return target.toString();
  } catch {
    return url;
  }
}

/** Opens a CORE app in a new tab, already signed in when possible. */
export function openSignedIn(url: string): void {
  const tab = window.open('', '_blank');
  if (!tab) {
    window.location.href = url;
    return;
  }
  tab.opener = null;
  void signedInLink(url).then((link) => {
    tab.location.href = link;
  });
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
