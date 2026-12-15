import type { AuthConfig } from '@hub/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarDays, KanbanSquare, Search, ShieldCheck } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Alert, Button, Field, Input } from '../components/ui';
import { api } from '../lib/api';
import {
  authErrorText,
  getSupabase,
  sendPasswordReset,
  signInWithPassword,
  updatePassword,
} from '../lib/auth';
import { keys } from '../lib/queries';

type View = 'sign-in' | 'forgot' | 'recovery';

const FEATURES = [
  {
    icon: KanbanSquare,
    title: 'Azure tickets, one board',
    text: 'Every story in the design bucket, synced and tracked.',
  },
  {
    icon: CalendarDays,
    title: 'Who is in, who is away',
    text: 'Leave calendar and availability for the whole team.',
  },
  {
    icon: Search,
    title: 'Find any Figma frame',
    text: 'Search the team’s files and jump straight to the frame.',
  },
];

export function SignInPage({ config }: { config: AuthConfig }) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>(() =>
    window.location.hash.includes('type=recovery') ? 'recovery' : 'sign-in',
  );
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (config.mode !== 'supabase') return;
    let unsubscribe: () => void = () => undefined;
    let gone = false;
    void getSupabase(config).then((supabase) => {
      if (gone) return;
      const { data } = supabase.auth.onAuthStateChange((event) => {
        if (event === 'PASSWORD_RECOVERY') {
          window.history.replaceState(null, '', window.location.pathname);
          setView('recovery');
        }
      });
      unsubscribe = () => data.subscription.unsubscribe();
    });
    return () => {
      gone = true;
      unsubscribe();
    };
  }, [config]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      if (config.mode === 'dev') {
        await api('POST', '/api/v1/auth/dev/session', {
          email: email.trim(),
          name: name.trim() || email.split('@')[0],
        });
        await queryClient.invalidateQueries({ queryKey: keys.session });
      } else if (view === 'sign-in') {
        await signInWithPassword(config, email.trim(), password);
        await queryClient.invalidateQueries({ queryKey: keys.session });
      } else if (view === 'forgot') {
        await sendPasswordReset(config, email.trim());
        setNotice('If that email has an account, we sent a reset link.');
      } else {
        if (password.length < 8) throw Object.assign(new Error('weak'), { code: 'weak_password' });
        await updatePassword(config, password);
        setView('sign-in');
        setPassword('');
        setNotice('Password updated. Sign in with your new password.');
      }
    } catch (caught) {
      setError(authErrorText(caught));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div className="aurora" aria-hidden />
      <section className="relative hidden flex-col justify-between p-12 lg:flex">
        <div className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="size-10" />
          <span className="text-lg font-semibold tracking-tight">CORE Design Hub</span>
        </div>
        <div className="max-w-xl">
          <h1 className="text-5xl leading-[1.05] font-semibold tracking-tight">
            The design team’s <span className="text-gradient">home base.</span>
          </h1>
          <p className="mt-5 text-lg text-text-muted">
            Tickets, people, leave and Figma in one place — with CORE AI Studio and Core Pixel one
            click away.
          </p>
          <ul className="mt-10 grid gap-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="glass fade-in flex items-start gap-4 p-4">
                <span className="bg-brand rounded-xl p-2.5 text-white">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span>
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-sm text-text-muted">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="flex items-center gap-2 text-xs text-text-faint">
          <ShieldCheck className="size-4" aria-hidden /> Same sign-in as CORE AI Studio. Only
          allowed team emails get in.
        </p>
      </section>

      <section className="flex items-center justify-center p-6">
        <form
          onSubmit={(e) => void submit(e)}
          className="glass-strong fade-in w-full max-w-sm space-y-5 p-8"
          aria-labelledby="signin-title"
        >
          <div className="flex items-center gap-3 lg:hidden">
            <img src="/favicon.svg" alt="" className="size-9" />
            <span className="font-semibold">CORE Design Hub</span>
          </div>
          <div>
            <h2 id="signin-title" className="text-2xl font-semibold tracking-tight">
              {view === 'forgot'
                ? 'Reset password'
                : view === 'recovery'
                  ? 'Choose a new password'
                  : 'Welcome back'}
            </h2>
            <p className="mt-1 text-sm text-text-muted">
              {config.mode === 'dev'
                ? 'Local test sign-in (no password).'
                : 'Sign in with your CORE account.'}
            </p>
          </div>
          {notice && <Alert tone="success">{notice}</Alert>}
          {error && <Alert>{error}</Alert>}
          {config.mode === 'dev' && (
            <Field label="Name">
              {(id) => (
                <Input
                  id={id}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                />
              )}
            </Field>
          )}
          {view !== 'recovery' && (
            <Field label="Work email">
              {(id) => (
                <Input
                  id={id}
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  spellCheck={false}
                />
              )}
            </Field>
          )}
          {config.mode === 'supabase' && view !== 'forgot' && (
            <Field label={view === 'recovery' ? 'New password' : 'Password'}>
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={view === 'recovery' ? 'new-password' : 'current-password'}
                />
              )}
            </Field>
          )}
          <Button type="submit" variant="primary" className="w-full" loading={pending}>
            {view === 'forgot'
              ? 'Send reset link'
              : view === 'recovery'
                ? 'Update password'
                : 'Sign in'}
          </Button>
          {config.mode === 'supabase' && view !== 'recovery' && (
            <button
              type="button"
              className="w-full text-center text-sm font-medium text-accent hover:underline"
              onClick={() => {
                setView(view === 'forgot' ? 'sign-in' : 'forgot');
                setError(null);
                setNotice(null);
              }}
            >
              {view === 'forgot' ? 'Back to sign in' : 'Forgot password?'}
            </button>
          )}
        </form>
      </section>
    </main>
  );
}
