import { HUB_STATE_LABEL, type Insights } from '@hub/contracts';
import {
  AlarmClock,
  CalendarCheck2,
  Flag,
  Footprints,
  GitBranch,
  Layers,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  Wand2,
  Zap,
} from 'lucide-react';
import { errorText } from '../lib/api';
import { useInsights } from '../lib/queries';
import { Alert, Spinner } from './ui';
import {
  AvatarStack,
  Donut,
  IconBubble,
  PillBars,
  Progress,
  Ring,
  Sparkline,
  StatusPill,
  WidgetCard,
} from './widgets';

const SERIES = [
  'var(--series-1)',
  'var(--series-2)',
  'var(--series-3)',
  'var(--series-4)',
  'var(--series-5)',
];
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDate().toString();
const longDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
const compact = (n: number) =>
  Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** The visual top of the dashboard: sprint ring + throughput, four metric tiles, work mix and parents. */
export function InsightsBoard({ onOpen }: { onOpen: (id: string) => void }) {
  const q = useInsights();
  if (q.isPending) return <Spinner label="Loading insights" />;
  if (q.isError) return <Alert>{errorText(q.error)}</Alert>;
  const d = q.data;
  return (
    <div className="space-y-5">
      <SprintHero d={d} />
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 2xl:grid-cols-4">
        <FocusTile d={d} />
        <TeamTile d={d} />
        <CycleTile d={d} />
        <AiTile d={d} />
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1.35fr]">
        <WorkMix d={d} />
        <ParentsCard d={d} onOpen={onOpen} />
      </div>
    </div>
  );
}

function SprintHero({ d }: { d: Insights }) {
  const s = d.sprint;
  const done14 = d.throughput.reduce((a, t) => a + t.done, 0);
  const pill =
    s.total === 0
      ? null
      : s.pct >= 70
        ? { tone: 'good' as const, text: 'Nearly there' }
        : s.pct >= 35
          ? { tone: 'info' as const, text: 'Keep going' }
          : { tone: 'warn' as const, text: 'Just started' };
  return (
    <WidgetCard hue="green" className="!p-6">
      <div className="grid gap-6 md:grid-cols-[auto_1px_1fr] md:items-center">
        <div className="flex flex-col items-center gap-3 md:items-start">
          {pill && (
            <StatusPill tone={pill.tone} icon={<Footprints className="size-3.5" />}>
              {pill.text}
            </StatusPill>
          )}
          <Ring
            value={s.done}
            max={Math.max(1, s.total)}
            size={184}
            stroke={16}
            hue="green"
            label={`${s.name ?? 'Sprint'}: ${String(s.done)} of ${String(s.total)} done`}
          >
            <div>
              <Flag className="mx-auto size-5 text-success" aria-hidden />
              <div className="mt-1 text-4xl font-bold tracking-tight tabular-nums">{s.pct}%</div>
              <div className="text-sm text-text-muted">
                {s.done}/{s.total} done
              </div>
            </div>
          </Ring>
          <div className="text-center md:text-left">
            <div className="text-sm font-semibold">{s.name ?? 'No sprint yet'}</div>
            <div className="text-xs text-text-faint">{s.inProgress} in progress or review</div>
          </div>
        </div>
        <div className="hidden h-full w-px bg-line md:block" aria-hidden />
        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <IconBubble hue="green">
                <CalendarCheck2 className="size-5" />
              </IconBubble>
              <div>
                <div className="text-3xl font-bold tabular-nums">{done14}</div>
                <div className="text-sm text-text-muted">tickets finished in 14 days</div>
              </div>
            </div>
            <span className="glass !rounded-full px-3 py-1.5 text-xs text-text-muted">
              {longDay(d.throughput[0]?.date ?? '')} – {longDay(d.throughput.at(-1)?.date ?? '')}
            </span>
          </div>
          <PillBars
            hue="green"
            unit="done"
            data={d.throughput.map((t) => ({
              label: day(t.date),
              sub: longDay(t.date),
              value: t.done,
            }))}
          />
        </div>
      </div>
    </WidgetCard>
  );
}

function FocusTile({ d }: { d: Insights }) {
  const f = d.focus;
  const open = d.stateMix.reduce((a, s) => a + s.count, 0);
  const onTime = Math.max(0, open - f.overdue);
  return (
    <WidgetCard hue="orange">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <IconBubble hue="orange">
            <AlarmClock className="size-5" />
          </IconBubble>
          <h3 className="font-semibold">Deadlines</h3>
        </div>
        {f.overdue ? (
          <StatusPill tone="bad">{f.overdue} late</StatusPill>
        ) : (
          <StatusPill tone="good">On time</StatusPill>
        )}
      </div>
      <div className="mt-4 flex items-end justify-between gap-2">
        <div>
          <div className="text-4xl font-bold tabular-nums">{f.dueThisWeek}</div>
          <div className="text-sm text-text-muted">due in 7 days</div>
          <div className="mt-2 text-xs text-text-faint">
            {f.blocked} blocked · {f.unassigned} unassigned
          </div>
        </div>
        <Ring
          value={onTime}
          max={Math.max(1, open)}
          size={92}
          stroke={10}
          hue="orange"
          label={`${String(onTime)} of ${String(open)} open tickets on time`}
        >
          <AlarmClock className="size-5 text-text-muted" aria-hidden />
        </Ring>
      </div>
    </WidgetCard>
  );
}

function TeamTile({ d }: { d: Insights }) {
  const t = d.team;
  const tone = t.size && t.available / t.size < 0.6 ? 'warn' : 'good';
  return (
    <WidgetCard hue="cyan">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <IconBubble hue="cyan">
            <Users className="size-5" />
          </IconBubble>
          <h3 className="font-semibold">Team today</h3>
        </div>
        <StatusPill tone={tone}>{tone === 'good' ? 'Good' : 'Thin'}</StatusPill>
      </div>
      <div className="mt-4 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="text-4xl font-bold tabular-nums">
            {t.available}
            <span className="text-lg font-medium text-text-faint">/{t.size}</span>
          </div>
          <div className="text-sm text-text-muted">available</div>
          <div className="mt-2 text-xs text-text-faint">
            {t.away.length} away · {t.wfh.length} from home
          </div>
        </div>
        <Ring
          value={t.available}
          max={Math.max(1, t.size)}
          size={92}
          stroke={10}
          hue="cyan"
          label={`${String(t.available)} of ${String(t.size)} available today`}
        >
          <Users className="size-5 text-text-muted" aria-hidden />
        </Ring>
      </div>
      {t.away.length > 0 && (
        <div className="mt-3 flex items-center gap-2">
          <AvatarStack names={t.away.map((u) => u.name)} />
          <span className="text-xs text-text-faint">on leave</span>
        </div>
      )}
    </WidgetCard>
  );
}

function CycleTile({ d }: { d: Insights }) {
  const weeks = d.cycle.weeks.map((w) => w.avgDays);
  const known = weeks.filter((v): v is number => v !== null);
  const last = known.at(-1);
  const prev = known.at(-2);
  const trend =
    last === undefined || prev === undefined
      ? null
      : last < prev * 0.9
        ? 'faster'
        : last > prev * 1.1
          ? 'slower'
          : 'stable';
  return (
    <WidgetCard hue="violet">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <IconBubble hue="violet">
            <Zap className="size-5" />
          </IconBubble>
          <h3 className="font-semibold">Cycle time</h3>
        </div>
        {trend && (
          <StatusPill
            tone={trend === 'slower' ? 'warn' : 'good'}
            icon={
              trend === 'slower' ? (
                <TrendingUp className="size-3.5" />
              ) : (
                <TrendingDown className="size-3.5" />
              )
            }
          >
            {trend === 'faster' ? 'Faster' : trend === 'slower' ? 'Slower' : 'Stable'}
          </StatusPill>
        )}
      </div>
      <div className="mt-4 flex items-end justify-between gap-2">
        <div>
          <div className="text-4xl font-bold tabular-nums">{d.cycle.avgDays ?? '—'}</div>
          <div className="text-sm text-text-muted">days, start → done</div>
          <div className="mt-2 text-xs text-text-faint">last 30 days</div>
        </div>
        <Sparkline
          values={weeks}
          hue="violet"
          width={120}
          label="Average cycle time per week, last 8 weeks"
        />
      </div>
    </WidgetCard>
  );
}

function AiTile({ d }: { d: Insights }) {
  const a = d.ai;
  const max = Math.max(1, ...a.daily.map((x) => x.designs + x.runs));
  return (
    <WidgetCard hue="pink">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <IconBubble hue="pink">
            <Wand2 className="size-5" />
          </IconBubble>
          <h3 className="font-semibold">AI designs</h3>
        </div>
        <StatusPill tone="info" icon={<Sparkles className="size-3.5" />}>
          30 days
        </StatusPill>
      </div>
      <div className="mt-4 flex items-end justify-between gap-2">
        <div>
          <div className="text-4xl font-bold tabular-nums">{a.designs}</div>
          <div className="text-sm text-text-muted">designs · {a.runs} AI runs</div>
          <div className="mt-2 text-xs text-text-faint">
            {compact(a.tokens)} tokens · ${a.costUsd.toFixed(2)}
          </div>
        </div>
        <div
          className="flex h-16 items-end gap-1"
          role="img"
          aria-label="AI runs per day, last 14 days"
        >
          {a.daily.map((x) => (
            <span
              key={x.date}
              title={`${longDay(x.date)}: ${String(x.designs)} designs, ${String(x.runs)} runs`}
              className="w-1.5 rounded-full"
              style={{
                height: `${String(Math.max(8, ((x.designs + x.runs) / max) * 100))}%`,
                background:
                  x.designs + x.runs
                    ? 'linear-gradient(180deg, #f9a8d4, #db2777)'
                    : 'var(--color-line)',
              }}
            />
          ))}
        </div>
      </div>
    </WidgetCard>
  );
}

function WorkMix({ d }: { d: Insights }) {
  const typed = d.typeMix.filter((t) => t.type !== 'Other');
  const top = typed.slice(0, 4);
  const rest = [...typed.slice(4), ...d.typeMix.filter((t) => t.type === 'Other')].reduce(
    (a, t) => ({ open: a.open + t.open, done: a.done + t.done }),
    { open: 0, done: 0 },
  );
  const rows = [...top, ...(rest.open + rest.done ? [{ type: 'Other', ...rest }] : [])].map(
    (t, i) => ({ ...t, color: SERIES[i] ?? SERIES[4] ?? '' }),
  );
  const open = rows.reduce((a, r) => a + r.open, 0);
  const states = d.stateMix.filter((s) => s.count > 0);
  const totalStates = states.reduce((a, s) => a + s.count, 0);
  return (
    <WidgetCard hue="blue" wave={false}>
      <div className="flex items-center gap-3">
        <IconBubble hue="blue">
          <Layers className="size-5" />
        </IconBubble>
        <div>
          <h3 className="font-semibold">Work mix</h3>
          <p className="text-xs text-text-faint">Open tickets by type</p>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-6">
        <Donut
          data={rows.map((r) => ({ label: r.type, value: r.open, color: r.color }))}
          label="Open tickets by type"
          center={
            <div>
              <div className="text-xs text-text-faint">Open</div>
              <div className="text-2xl font-bold tabular-nums">{open}</div>
            </div>
          }
        />
        <ul className="min-w-40 flex-1 space-y-2.5 text-sm">
          {rows.map((r) => (
            <li key={r.type} className="flex items-center gap-2.5">
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ background: r.color }}
                aria-hidden
              />
              <span className="flex-1 truncate">{r.type}</span>
              <span className="font-semibold tabular-nums">{r.open}</span>
              <span className="w-16 text-right text-xs text-text-faint">{r.done} done</span>
            </li>
          ))}
        </ul>
      </div>
      {totalStates > 0 && (
        <div className="mt-6">
          <div className="mb-2 text-xs font-medium text-text-muted">Where open work sits</div>
          <div
            className="flex h-9 gap-1 overflow-hidden rounded-xl"
            role="img"
            aria-label="Open tickets by state"
          >
            {states.map((s, i) => (
              <div
                key={s.state}
                title={`${HUB_STATE_LABEL[s.state]}: ${String(s.count)}`}
                className="flex min-w-8 items-center justify-center rounded-lg text-[11px] font-semibold text-white"
                style={{
                  flexGrow: s.count,
                  background:
                    s.state === 'blocked'
                      ? 'var(--color-danger)'
                      : `color-mix(in oklab, var(--series-1) ${String(100 - i * 18)}%, var(--color-bg))`,
                }}
              >
                {s.count}
              </div>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-faint">
            {states.map((s) => (
              <span key={s.state}>
                {HUB_STATE_LABEL[s.state]} <b className="text-text">{s.count}</b>
              </span>
            ))}
          </div>
        </div>
      )}
    </WidgetCard>
  );
}

function ParentsCard({ d, onOpen }: { d: Insights; onOpen: (id: string) => void }) {
  return (
    <WidgetCard hue="violet" wave={false}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <IconBubble hue="violet">
            <GitBranch className="size-5" />
          </IconBubble>
          <div>
            <h3 className="font-semibold">Parents in flight</h3>
            <p className="text-xs text-text-faint">Features and stories with open child work</p>
          </div>
        </div>
      </div>
      {d.parents.length === 0 ? (
        <p className="mt-6 text-sm text-text-muted">
          No parent tickets with open children yet. Parent links come from Azure on the next sync.
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {d.parents.map((p, i) => {
            const hue =
              (['violet', 'cyan', 'pink', 'orange', 'blue', 'green'] as const)[i % 6] ?? 'violet';
            const body = (
              <>
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-line px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-text-muted uppercase">
                    {p.type ?? 'Parent'}
                  </span>
                  <span className="text-xs text-text-faint">#{p.adoId}</span>
                  <span className="ml-auto text-sm font-semibold tabular-nums">
                    {p.done}/{p.total}
                  </span>
                </div>
                <div className="mt-1 truncate text-sm font-medium">{p.title}</div>
                <div className="mt-2">
                  <Progress value={p.done} max={p.total} hue={hue} />
                </div>
              </>
            );
            return (
              <li key={p.adoId}>
                {p.id ? (
                  <button
                    type="button"
                    onClick={() => p.id && onOpen(p.id)}
                    className="w-full rounded-2xl p-3 text-left transition hover:bg-line/60"
                  >
                    {body}
                  </button>
                ) : (
                  <a
                    href={p.url ?? undefined}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-2xl p-3 transition hover:bg-line/60"
                  >
                    {body}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </WidgetCard>
  );
}
