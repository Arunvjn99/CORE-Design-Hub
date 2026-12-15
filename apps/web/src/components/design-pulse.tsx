import { PULSE_KIND_LABEL, type Pulse, type PulseItem, type PulseKind } from '@hub/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Lightbulb,
  Newspaper,
  Sparkles,
  Timer,
  Trophy,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, errorText, get } from '../lib/api';
import { cx } from './ui';
import { AvatarStack, IconBubble, WidgetCard, hueSolid, type Hue } from './widgets';

const KIND_HUE: Record<PulseKind, Hue> = {
  trend: 'violet',
  case_study: 'pink',
  research: 'cyan',
  ai: 'blue',
  tech: 'amber',
};
const FILTERS: { id: 'all' | PulseKind; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'trend', label: 'Trends' },
  { id: 'case_study', label: 'Case studies' },
  { id: 'research', label: 'Research' },
  { id: 'ai', label: 'AI' },
  { id: 'tech', label: 'Tech' },
];

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return '';
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (m < 60) return `${String(Math.max(1, m))}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${String(h)}h`;
  return `${String(Math.round(h / 24))}d`;
}

/** Only start loading once the widget is near the screen: it is the lowest-priority card. */
function useNearScreen<T extends Element>() {
  const ref = useRef<T>(null);
  // Without IntersectionObserver (old browsers, tests) just load straight away.
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return { ref, near };
}

function Source({ item }: { item: PulseItem }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs">
      <span
        aria-hidden
        className="size-2 shrink-0 rounded-full"
        style={{ background: hueSolid(KIND_HUE[item.kind]) }}
      />
      <span className="truncate">{item.source}</span>
      {item.publishedAt && <span className="shrink-0 opacity-70">· {ago(item.publishedAt)}</span>}
    </span>
  );
}

function Thumb({ src, className }: { src: string | null; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken)
    return (
      <div
        aria-hidden
        className={cx(
          'grid place-items-center bg-gradient-to-br from-violet-500/25 via-pink-500/15 to-cyan-500/25',
          className,
        )}
      >
        <Newspaper className="size-5 opacity-50" />
      </div>
    );
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className={cx('object-cover', className)}
    />
  );
}

function Highlights({ items }: { items: PulseItem[] }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = items.length;
  useEffect(() => {
    if (count < 2 || paused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setI((x) => (x + 1) % count), 7000);
    return () => clearInterval(t);
  }, [count, paused]);
  const cur = items[i % Math.max(1, count)];
  if (!cur) return null;
  const go = (d: number) => setI((x) => (x + d + count) % count);
  return (
    <div
      className="group relative h-44 overflow-hidden rounded-2xl sm:h-48"
      role="region"
      aria-roledescription="carousel"
      aria-label="Highlights"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Thumb key={cur.id} src={cur.image} className="fade-in absolute inset-0 size-full" />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent"
      />
      <a
        href={cur.url}
        target="_blank"
        rel="noopener noreferrer"
        className="absolute inset-0 flex flex-col justify-end p-4 text-white focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-white"
        aria-label={`${cur.title} — ${cur.source} (opens in a new tab)`}
      >
        <span className="mb-1 flex items-center gap-2 text-xs text-white/85">
          <span className="rounded-full bg-white/20 px-2 py-0.5 font-medium backdrop-blur">
            {PULSE_KIND_LABEL[cur.kind]}
          </span>
          <span className="truncate">
            {cur.source}
            {cur.publishedAt ? ` · ${ago(cur.publishedAt)}` : ''}
          </span>
        </span>
        <span className="line-clamp-2 text-base leading-snug font-semibold sm:text-lg">
          {cur.title}
        </span>
      </a>
      {count > 1 && (
        <>
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label="Previous highlight"
            className="absolute top-1/2 left-2 grid size-8 -translate-y-1/2 place-items-center rounded-lg bg-black/45 text-white opacity-0 backdrop-blur transition group-hover:opacity-100 focus-visible:opacity-100"
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => go(1)}
            aria-label="Next highlight"
            className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-lg bg-black/45 text-white opacity-0 backdrop-blur transition group-hover:opacity-100 focus-visible:opacity-100"
          >
            <ChevronRight className="size-4" />
          </button>
          <div className="absolute right-4 bottom-2 flex gap-1" aria-hidden>
            {items.map((h, n) => (
              <span
                key={h.id}
                className={cx(
                  'h-1 rounded-full transition-all',
                  n === i % count ? 'w-5 bg-white' : 'w-2.5 bg-white/40',
                )}
              />
            ))}
          </div>
          <span className="sr-only" aria-live="polite">
            {`Highlight ${String((i % count) + 1)} of ${String(count)}`}
          </span>
        </>
      )}
    </div>
  );
}

function FactTile({ fact }: { fact: Pulse['fact'] }) {
  return (
    <div className="glass-soft flex flex-col gap-2 rounded-2xl p-4">
      <span className="text-text-muted flex items-center gap-1.5 text-xs font-medium tracking-wide uppercase">
        <Lightbulb className="size-3.5 text-amber-500" aria-hidden /> Design fact of the day
      </span>
      <p className="text-sm leading-relaxed">{fact.text}</p>
      {fact.source && <span className="text-text-muted mt-auto text-xs">— {fact.source}</span>}
    </div>
  );
}

function ChallengeTile({ challenge }: { challenge: Pulse['challenge'] }) {
  const qc = useQueryClient();
  const toggle = useMutation({
    mutationFn: () =>
      api<Pick<Pulse['challenge'], 'joined' | 'people'>>(
        challenge.joined ? 'DELETE' : 'POST',
        '/api/v1/pulse/challenge',
      ),
    onSuccess: (r) =>
      qc.setQueryData<Pulse>(['pulse'], (p) =>
        p ? { ...p, challenge: { ...p.challenge, joined: r.joined, people: r.people } } : p,
      ),
  });
  return (
    <div className="glass-soft flex flex-col gap-2 rounded-2xl p-4">
      <span className="text-text-muted flex items-center gap-1.5 text-xs font-medium tracking-wide uppercase">
        <Trophy className="size-3.5 text-pink-500" aria-hidden /> Team challenge
      </span>
      <p className="text-sm font-semibold">{challenge.title}</p>
      <p className="text-text-muted text-sm leading-relaxed">{challenge.brief}</p>
      <div className="mt-auto flex flex-wrap items-center gap-3 pt-1">
        <span className="text-text-muted flex items-center gap-1 text-xs">
          <Timer className="size-3.5" aria-hidden /> {challenge.minutes} min
        </span>
        {challenge.people.length > 0 ? (
          <span className="flex items-center gap-2">
            <AvatarStack names={challenge.people.map((p) => p.name)} max={4} />
            <span className="text-text-muted text-xs">{challenge.people.length} in</span>
          </span>
        ) : (
          <span className="text-text-muted text-xs">Be the first to take it on</span>
        )}
        <button
          type="button"
          onClick={() => toggle.mutate()}
          disabled={toggle.isPending}
          aria-pressed={challenge.joined}
          className={cx(
            'ml-auto rounded-full px-3 py-1.5 text-xs font-semibold transition disabled:opacity-60',
            challenge.joined
              ? 'bg-success/15 text-success hover:bg-success/25'
              : 'bg-brand text-white hover:opacity-90',
          )}
        >
          {challenge.joined ? "I'm in ✓" : "I'm in"}
        </button>
      </div>
      {toggle.isError && <p className="text-danger text-xs">{errorText(toggle.error)}</p>}
    </div>
  );
}

function ArticleCard({ item }: { item: PulseItem }) {
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      className="glass-soft group flex gap-3 rounded-2xl p-2.5 transition hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <Thumb src={item.image} className="size-16 shrink-0 rounded-xl sm:size-[4.5rem]" />
      <span className="flex min-w-0 flex-1 flex-col gap-1 py-0.5">
        <span className="text-text-muted">
          <Source item={item} />
        </span>
        <span className="line-clamp-2 text-sm leading-snug font-medium group-hover:underline">
          {item.title}
        </span>
        <span className="text-text-muted text-[11px]">{PULSE_KIND_LABEL[item.kind]}</span>
      </span>
      <ExternalLink
        className="text-text-muted mt-1 size-3.5 shrink-0 opacity-0 transition group-hover:opacity-100"
        aria-hidden
      />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

export function DesignPulse() {
  const { ref, near } = useNearScreen<HTMLDivElement>();
  const [filter, setFilter] = useState<'all' | PulseKind>('all');
  const [more, setMore] = useState(false);
  const q = useQuery({
    queryKey: ['pulse'],
    queryFn: () => get<Pulse>('/api/v1/pulse'),
    enabled: near,
    staleTime: 30 * 60_000,
  });
  const all = q.data ? [...q.data.highlights, ...q.data.items] : [];
  const list = filter === 'all' ? (q.data?.items ?? []) : all.filter((i) => i.kind === filter);
  const shown = list.slice(0, more ? 18 : 6);

  return (
    <div ref={ref}>
      <WidgetCard hue="pink" wave={false} className="mt-8">
        <header className="mb-4 flex flex-wrap items-center gap-3">
          <IconBubble hue="pink">
            <Sparkles className="size-5" aria-hidden />
          </IconBubble>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">Design pulse</h2>
            <p className="text-text-muted text-xs">
              Today’s UI, UX, AI and tech reading — plus a fact and a team challenge
            </p>
          </div>
        </header>

        {!near || q.isPending ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading Design pulse">
            <div className="h-44 bg-[var(--color-glass-strong)] animate-pulse rounded-2xl" />
            <div className="grid gap-3 md:grid-cols-2">
              <div className="h-28 bg-[var(--color-glass-strong)] animate-pulse rounded-2xl" />
              <div className="h-28 bg-[var(--color-glass-strong)] animate-pulse rounded-2xl" />
            </div>
          </div>
        ) : q.isError ? (
          <p className="text-text-muted text-sm">
            Design pulse could not load right now. {errorText(q.error)}
          </p>
        ) : (
          <div className="space-y-4">
            {q.data.highlights.length > 0 && <Highlights items={q.data.highlights} />}
            <div className="grid gap-3 md:grid-cols-2">
              <FactTile fact={q.data.fact} />
              <ChallengeTile challenge={q.data.challenge} />
            </div>
            <div>
              <div
                className="mb-3 flex flex-wrap gap-1.5"
                role="radiogroup"
                aria-label="Show articles about"
              >
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={filter === f.id}
                    onClick={() => {
                      setFilter(f.id);
                      setMore(false);
                    }}
                    className={cx(
                      'rounded-full px-3 py-1 text-xs font-medium transition',
                      filter === f.id
                        ? 'bg-brand text-white'
                        : 'glass-soft text-text-muted hover:text-text',
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {shown.length === 0 ? (
                <p className="text-text-muted text-sm">Nothing new here today.</p>
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                  {shown.map((item) => (
                    <ArticleCard key={item.id} item={item} />
                  ))}
                </div>
              )}
              <div className="text-text-muted mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  {q.data.updatedAt ? `Updated ${ago(q.data.updatedAt)} ago` : ''}
                  {q.data.failedSources.length > 0
                    ? ` · ${String(q.data.failedSources.length)} source${q.data.failedSources.length > 1 ? 's' : ''} unavailable`
                    : ''}
                </span>
                {list.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setMore((m) => !m)}
                    className="text-brand font-medium hover:underline"
                  >
                    {more ? 'Show less' : `Show more (${String(Math.min(list.length, 18) - 6)})`}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </WidgetCard>
    </div>
  );
}
