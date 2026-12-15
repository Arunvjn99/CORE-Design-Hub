import {
  canManageTeam,
  HUB_STATE_LABEL,
  type HeadDashboard,
  type MyWork,
  type Session,
} from '@hub/contracts';
import {
  AlarmClock,
  ArrowRight,
  ArrowUpRight,
  BellRing,
  CalendarDays,
  CheckCircle2,
  CircleDashed,
  Gauge,
  Inbox,
  Palmtree,
  Sparkles,
  Timer,
  UserX,
  Wand2,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { DesignPulse } from '../components/design-pulse';
import { InsightsBoard } from '../components/insights';
import { DueBadge, StateBadge, TicketCard, TicketDrawer } from '../components/tickets';
import {
  Alert,
  Avatar,
  Badge,
  Card,
  CardTitle,
  cx,
  Empty,
  PageHeader,
  Spinner,
  Stat,
} from '../components/ui';
import { errorText } from '../lib/api';
import { openSignedIn } from '../lib/auth';
import { shortDate, todayIso, weekday } from '../lib/format';
import { useMyWork, useTeamDashboard } from '../lib/queries';

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

export function HomePage({ session }: { session: Session }) {
  const manager = canManageTeam(session.user.role);
  const [view, setView] = useState<'team' | 'me'>(manager ? 'team' : 'me');
  const [openId, setOpenId] = useState<string | null>(null);
  const first = session.user.name.split(' ')[0] ?? session.user.name;

  return (
    <div className="fade-in">
      <PageHeader
        title={`${greeting()}, ${first}`}
        subtitle={new Date().toLocaleDateString(undefined, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })}
        actions={
          manager && (
            <div
              className="glass flex gap-1 !rounded-xl p-1"
              role="tablist"
              aria-label="Dashboard view"
            >
              {(['team', 'me'] as const).map((v) => (
                <button
                  key={v}
                  role="tab"
                  type="button"
                  aria-selected={view === v}
                  onClick={() => setView(v)}
                  className={cx(
                    'rounded-lg px-3 py-1.5 text-sm font-medium transition',
                    view === v ? 'bg-brand text-white' : 'text-text-muted hover:text-text',
                  )}
                >
                  {v === 'team' ? 'Team' : 'My work'}
                </button>
              ))}
            </div>
          )
        }
      />
      <InsightsBoard onOpen={setOpenId} />
      <div className="mt-8" />
      {view === 'team' && manager ? (
        <TeamView onOpen={setOpenId} />
      ) : (
        <MyView session={session} onOpen={setOpenId} />
      )}
      {/* Lowest priority: last on the page, and it only loads when scrolled near. */}
      <DesignPulse />
      <TicketDrawer id={openId} onClose={() => setOpenId(null)} session={session} />
    </div>
  );
}

function TeamView({ onOpen }: { onOpen: (id: string) => void }) {
  const q = useTeamDashboard(true);
  if (q.isPending) return <Spinner />;
  if (q.isError) return <Alert>{errorText(q.error)}</Alert>;
  const d: HeadDashboard = q.data;
  const capacityTone = d.capacityPct > 100 ? 'danger' : d.capacityPct > 80 ? 'warning' : 'success';
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="Open tickets"
          value={d.stats.open}
          icon={<Inbox className="size-4" />}
          tone="accent"
        />
        <Stat
          label="Delayed"
          value={d.stats.delayed}
          icon={<AlarmClock className="size-4" />}
          tone={d.stats.delayed ? 'danger' : 'success'}
          hint="Past due date"
        />
        <Stat
          label="Unassigned"
          value={d.stats.unassigned}
          icon={<UserX className="size-4" />}
          tone={d.stats.unassigned ? 'warning' : 'neutral'}
        />
        <Stat
          label="On leave today"
          value={d.stats.onLeaveToday}
          icon={<Palmtree className="size-4" />}
          tone="info"
        />
        <Stat
          label="Done this week"
          value={d.stats.doneThisWeek}
          icon={<CheckCircle2 className="size-4" />}
          tone="success"
        />
        <Stat
          label="Avg. cycle time"
          value={d.stats.avgCycleDays === null ? '—' : `${String(d.stats.avgCycleDays)}d`}
          icon={<Timer className="size-4" />}
          hint="Start → done, last 90 days"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardTitle
            icon={<Sparkles className="size-4 text-accent" />}
            action={
              <Link to="/tickets" className="text-xs text-accent hover:underline">
                All tickets
              </Link>
            }
          >
            Who is working on what
          </CardTitle>
          {d.people.length === 0 ? (
            <Empty title="No team members yet">People appear here after their first sign-in.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {d.people.map((p) => (
                <li key={p.user.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-start">
                  <div className="flex w-52 shrink-0 items-center gap-3">
                    <Avatar id={p.user.id} name={p.user.name} size={36} away={p.onLeave} />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{p.user.name}</div>
                      <div className="truncate text-xs text-text-faint">
                        {p.onLeave ? (
                          <span className="text-warning">On leave today</span>
                        ) : (
                          (p.user.title ?? `${String(p.tickets.length)} open`)
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-1 flex-wrap gap-2">
                    {p.tickets.length === 0 && (
                      <span className="py-1 text-xs text-text-faint">Free for new work</span>
                    )}
                    {p.tickets.slice(0, 4).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onOpen(t.id)}
                        className={cx(
                          'glass flex max-w-full items-center gap-2 !rounded-xl px-2.5 py-1.5 text-left text-xs hover:border-line-strong',
                          t.delayedDays > 0 && 'border-danger/35',
                        )}
                      >
                        <StateBadge state={t.hubState} />
                        <span className="max-w-56 truncate">{t.title}</span>
                        {t.delayedDays > 0 && (
                          <span className="font-medium text-danger">{t.delayedDays}d late</span>
                        )}
                      </button>
                    ))}
                    {p.tickets.length > 4 && (
                      <Link
                        to={`/tickets?assignee=${p.user.id}`}
                        className="self-center text-xs text-accent hover:underline"
                      >
                        +{p.tickets.length - 4} more
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardTitle icon={<Gauge className="size-4 text-accent-2" />}>Team capacity</CardTitle>
            <div className="flex items-end justify-between">
              <span className="text-4xl font-semibold tabular-nums">{d.capacityPct}%</span>
              <Badge tone={capacityTone}>
                {d.capacityPct > 100 ? 'Over capacity' : d.capacityPct > 80 ? 'Busy' : 'Healthy'}
              </Badge>
            </div>
            <div
              className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/8"
              role="meter"
              aria-valuenow={d.capacityPct}
              aria-valuemin={0}
              aria-valuemax={200}
              aria-label="Team capacity"
            >
              <div
                className={cx(
                  'h-full rounded-full',
                  capacityTone === 'danger'
                    ? 'bg-danger'
                    : capacityTone === 'warning'
                      ? 'bg-warning'
                      : 'bg-gradient-to-r from-accent to-accent-2',
                )}
                style={{ width: `${String(Math.min(100, d.capacityPct))}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-text-faint">
              Assigned open tickets against people available today (4 each).
            </p>
          </Card>

          <Card>
            <CardTitle
              icon={<CalendarDays className="size-4 text-accent-3" />}
              action={
                <Link to="/leave" className="text-xs text-accent hover:underline">
                  {d.pendingLeave > 0 ? `${String(d.pendingLeave)} to approve` : 'Calendar'}
                </Link>
              }
            >
              This week
            </CardTitle>
            <ol className="grid grid-cols-5 gap-2">
              {d.leaveWeek.map((day) => (
                <li
                  key={day.date}
                  className={cx(
                    'rounded-xl border border-line p-2 text-center',
                    day.date === todayIso() && 'border-accent/50 bg-accent/10',
                  )}
                >
                  <div className="text-[11px] font-medium text-text-muted">{weekday(day.date)}</div>
                  <div className="text-xs text-text-faint">{shortDate(day.date)}</div>
                  <div className="mt-2 flex min-h-6 flex-wrap justify-center gap-0.5">
                    {day.people.length === 0 ? (
                      <span className="text-[11px] text-success">All in</span>
                    ) : (
                      day.people.map((p) => <Avatar key={p.id} id={p.id} name={p.name} size={20} />)
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <Card>
        <CardTitle icon={<AlarmClock className="size-4 text-danger" />}>
          Delays & blockers
        </CardTitle>
        {d.delays.length === 0 ? (
          <Empty icon={<CheckCircle2 className="size-5 text-success" />} title="Nothing is late">
            Every open ticket is on time.
          </Empty>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {d.delays.map((t) => (
              <TicketCard key={t.id} ticket={t} onOpen={onOpen} />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function MyView({ session, onOpen }: { session: Session; onOpen: (id: string) => void }) {
  const q = useMyWork();
  if (q.isPending) return <Spinner />;
  if (q.isError) return <Alert>{errorText(q.error)}</Alert>;
  const d: MyWork = q.data;
  const upcomingLeave = d.leave.filter((l) => l.endDate >= todayIso());
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label="My open tickets"
          value={d.stats.open}
          icon={<CircleDashed className="size-4" />}
          tone="accent"
        />
        <Stat
          label="Due in 7 days"
          value={d.stats.dueThisWeek}
          icon={<AlarmClock className="size-4" />}
          tone={d.stats.dueThisWeek ? 'warning' : 'neutral'}
        />
        <Stat
          label="Done this month"
          value={d.stats.doneThisMonth}
          icon={<CheckCircle2 className="size-4" />}
          tone="success"
        />
        <Stat
          label="My avg. cycle"
          value={d.stats.avgCycleDays === null ? '—' : `${String(d.stats.avgCycleDays)}d`}
          icon={<Timer className="size-4" />}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardTitle
            icon={<Inbox className="size-4 text-accent" />}
            action={
              <Link to="/tickets?assignee=me" className="text-xs text-accent hover:underline">
                Open board
              </Link>
            }
          >
            My tickets
          </CardTitle>
          {d.tickets.length === 0 ? (
            <Empty icon={<Inbox className="size-5" />} title="No open tickets">
              New Azure tickets assigned to you appear here after a sync.
            </Empty>
          ) : (
            <ul className="space-y-2">
              {d.tickets.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(t.id)}
                    className={cx(
                      'glass flex w-full items-center gap-3 !rounded-xl p-3 text-left transition hover:border-line-strong',
                      t.delayedDays > 0 && 'border-danger/35',
                    )}
                  >
                    <StateBadge state={t.hubState} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{t.title}</span>
                      <span className="block text-xs text-text-faint">
                        {t.adoId ? `#${String(t.adoId)} · ` : ''}
                        {HUB_STATE_LABEL[t.hubState]}
                      </span>
                    </span>
                    <DueBadge ticket={t} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <Card className="relative overflow-hidden">
            <div
              className="pointer-events-none absolute -top-16 -right-16 size-48 rounded-full bg-accent/30 blur-3xl"
              aria-hidden
            />
            <CardTitle icon={<Sparkles className="size-4 text-accent" />}>Your tools</CardTitle>
            <div className="grid gap-3">
              <ToolTile
                name="CORE AI Studio"
                text="Story → UX plan → Figma screens → code"
                url={session.apps.aiStudioUrl}
                icon={Wand2}
                tint="from-violet-500 to-fuchsia-500"
              />
              <ToolTile
                name="Core Pixel"
                text="Build CORE modules in the dev structure"
                url={session.apps.pixelUrl}
                icon={Sparkles}
                tint="from-cyan-500 to-blue-500"
              />
            </div>
          </Card>

          <Card>
            <CardTitle icon={<BellRing className="size-4 text-warning" />}>
              Follow-ups due
            </CardTitle>
            {d.followUpsDue.length === 0 ? (
              <p className="text-sm text-text-faint">Nothing to chase this week.</p>
            ) : (
              <ul className="space-y-2">
                {d.followUpsDue.map((f, i) => (
                  <li key={`${f.ticketId}-${String(i)}`}>
                    <button
                      type="button"
                      onClick={() => onOpen(f.ticketId)}
                      className="w-full rounded-xl p-2 text-left hover:bg-white/6"
                    >
                      <div className="flex items-center gap-2 text-xs">
                        <Badge tone={f.remindOn <= todayIso() ? 'danger' : 'warning'}>
                          {shortDate(f.remindOn)}
                        </Badge>
                        <span className="truncate text-text-faint">{f.ticketTitle}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm">{f.body}</p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardTitle
              icon={<Palmtree className="size-4 text-accent-2" />}
              action={
                <Link to="/leave" className="text-xs text-accent hover:underline">
                  Request leave
                </Link>
              }
            >
              My leave
            </CardTitle>
            {upcomingLeave.length === 0 ? (
              <p className="text-sm text-text-faint">No leave planned.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {upcomingLeave.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2">
                    <span>
                      {shortDate(l.startDate)} – {shortDate(l.endDate)}
                    </span>
                    <Badge
                      tone={
                        l.status === 'approved'
                          ? 'success'
                          : l.status === 'pending'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {l.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function ToolTile({
  name,
  text,
  url,
  icon: Icon,
  tint,
}: {
  name: string;
  text: string;
  url: string | null;
  icon: typeof Wand2;
  tint: string;
}) {
  const inner = (
    <>
      <span className={cx('rounded-xl bg-gradient-to-br p-2.5 text-white shadow-lg', tint)}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{name}</span>
        <span className="block truncate text-xs text-text-muted">
          {url ? text : 'Link not set yet — ask an admin'}
        </span>
      </span>
      {url ? (
        <ArrowUpRight className="size-4 text-text-faint" aria-hidden />
      ) : (
        <ArrowRight className="size-4 opacity-0" aria-hidden />
      )}
    </>
  );
  const cls = 'glass flex items-center gap-3 !rounded-2xl p-3 transition';
  return url ? (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        openSignedIn(url);
      }}
      className={cx(cls, 'hover:-translate-y-0.5 hover:border-line-strong')}
    >
      {inner}
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  ) : (
    <div className={cx(cls, 'opacity-60')}>{inner}</div>
  );
}
