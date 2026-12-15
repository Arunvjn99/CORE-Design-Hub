import { canManageTeam, type Session } from '@hub/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  ArrowUpRight,
  CalendarDays,
  History,
  Home,
  KanbanSquare,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Sparkles,
  Sun,
  Users,
  Wand2,
} from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { Avatar, cx } from '../components/ui';
import { api } from '../lib/api';
import { forgetSupabase, openSignedIn } from '../lib/auth';
import { keys } from '../lib/queries';

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/tickets', label: 'Tickets', icon: KanbanSquare },
  { to: '/team', label: 'Team', icon: Users },
  { to: '/leave', label: 'Leave', icon: CalendarDays },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/search', label: 'Search', icon: Search },
];
const ADMIN_NAV = [
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/audit', label: 'Audit log', icon: History },
];

function useTheme() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    localStorage.getItem('hub-theme') === 'light' ? 'light' : 'dark',
  );
  useEffect(() => {
    document.documentElement.dataset['theme'] = theme;
    localStorage.setItem('hub-theme', theme);
  }, [theme]);
  return [theme, () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))] as const;
}

function AppLink({
  name,
  url,
  icon: Icon,
  tint,
}: {
  name: string;
  url: string | null;
  icon: typeof Sparkles;
  tint: string;
}) {
  const body = (
    <>
      <span className={cx('rounded-lg p-1.5 text-white', tint)}>
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="flex-1 truncate">{name}</span>
      {url && <ArrowUpRight className="size-3.5 opacity-60" aria-hidden />}
    </>
  );
  const cls = 'flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition';
  if (!url)
    return (
      <span
        className={cx(cls, 'cursor-not-allowed opacity-50')}
        title="An admin can add this link in Settings"
      >
        {body}
      </span>
    );
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        openSignedIn(url);
      }}
      className={cx(cls, 'text-text-muted hover:bg-white/8 hover:text-text')}
    >
      {body}
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

export function Shell({ session }: { session: Session }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [theme, toggleTheme] = useTheme();
  const [navOpen, setNavOpen] = useState(false);
  const [q, setQ] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const manager = canManageTeam(session.user.role);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function signOut() {
    await api('POST', '/api/v1/auth/logout').catch(() => undefined);
    await forgetSupabase();
    queryClient.clear();
    await queryClient.invalidateQueries({ queryKey: keys.session });
  }

  function search(e: FormEvent) {
    e.preventDefault();
    if (q.trim().length >= 2) void navigate(`/search?q=${encodeURIComponent(q.trim())}`);
  }

  const link = ({ isActive }: { isActive: boolean }) =>
    cx(
      'group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition',
      isActive
        ? 'bg-white/10 text-text shadow-[inset_0_0_0_1px_var(--color-line-strong)]'
        : 'text-text-muted hover:bg-white/6 hover:text-text',
    );

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col gap-6 p-4">
      <div className="flex items-center gap-3 px-2 pt-1">
        <img src="/favicon.svg" alt="" className="size-9" />
        <div className="leading-tight">
          <div className="text-sm font-semibold tracking-tight">CORE Design Hub</div>
          <div className="text-[11px] text-text-faint">Design team workspace</div>
        </div>
      </div>
      <ul className="space-y-1">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <li key={to}>
            <NavLink to={to} end={end} className={link} onClick={() => setNavOpen(false)}>
              <Icon className="size-4" aria-hidden />
              {label}
            </NavLink>
          </li>
        ))}
        {manager &&
          ADMIN_NAV.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink to={to} className={link} onClick={() => setNavOpen(false)}>
                <Icon className="size-4" aria-hidden />
                {label}
              </NavLink>
            </li>
          ))}
      </ul>
      <div>
        <div className="px-3 pb-2 text-[11px] font-semibold tracking-wider text-text-faint uppercase">
          Apps
        </div>
        <div className="space-y-1">
          <AppLink
            name="CORE AI Studio"
            url={session.apps.aiStudioUrl}
            icon={Wand2}
            tint="bg-gradient-to-br from-violet-500 to-fuchsia-500"
          />
          <AppLink
            name="Core Pixel"
            url={session.apps.pixelUrl}
            icon={Sparkles}
            tint="bg-gradient-to-br from-cyan-500 to-blue-500"
          />
        </div>
      </div>
      <div className="mt-auto space-y-2">
        <div className="glass flex items-center gap-3 !rounded-2xl p-3">
          <Avatar id={session.user.id} name={session.user.name} size={34} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{session.user.name}</div>
            <div className="truncate text-[11px] text-text-faint capitalize">
              {session.user.title ?? session.user.role}
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-lg p-1.5 text-text-muted hover:bg-white/10 hover:text-text"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            className="rounded-lg p-1.5 text-text-muted hover:bg-white/10 hover:text-text"
            aria-label="Sign out"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="min-h-dvh">
      <div className="aurora" aria-hidden />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>
      <aside className="glass fixed inset-y-3 left-3 z-30 hidden w-64 !rounded-3xl lg:block">
        {sidebar}
      </aside>
      {navOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm lg:hidden"
          onClick={() => setNavOpen(false)}
        >
          <aside
            className="glass-strong h-full w-72 !rounded-none !rounded-r-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebar}
          </aside>
        </div>
      )}
      <div className="lg:pl-[17.5rem]">
        <header className="sticky top-0 z-20 px-4 pt-3 md:px-8">
          <div className="glass flex items-center gap-3 !rounded-2xl px-3 py-2">
            <button
              type="button"
              className="rounded-lg p-2 text-text-muted hover:bg-white/10 lg:hidden"
              onClick={() => setNavOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="size-5" />
            </button>
            <form onSubmit={search} role="search" className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-faint"
                aria-hidden
              />
              <input
                ref={searchRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search tickets, people, Figma files…"
                aria-label="Search"
                className="h-10 w-full rounded-xl bg-transparent pr-14 pl-9 text-sm placeholder:text-text-faint focus:bg-white/5 focus:outline-none"
              />
              <kbd className="absolute top-1/2 right-3 hidden -translate-y-1/2 rounded-md border border-line px-1.5 py-0.5 text-[10px] text-text-faint sm:block">
                ⌘K
              </kbd>
            </form>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-[1400px] px-4 py-6 md:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
