import {
  canManageTeam,
  HUB_STATE_LABEL,
  hubStates,
  type HubState,
  type Session,
  type Ticket,
  ticketLevel,
} from '@hub/contracts';
import { useMutation } from '@tanstack/react-query';
import { KanbanSquare, LayoutList, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  DueBadge,
  NewTicketDialog,
  StateBadge,
  TicketCard,
  TicketDrawer,
  useTicketRefresh,
} from '../components/tickets';
import {
  Alert,
  Avatar,
  Button,
  cx,
  Empty,
  Input,
  PageHeader,
  Select,
  Spinner,
} from '../components/ui';
import { api, errorText } from '../lib/api';
import { shortDate, timeAgo } from '../lib/format';
import { usePeople, useTickets } from '../lib/queries';

const COLUMN_ACCENT: Record<HubState, string> = {
  new: 'from-slate-400/60',
  triage: 'from-info/70',
  in_progress: 'from-accent/80',
  review: 'from-warning/70',
  blocked: 'from-danger/70',
  done: 'from-success/70',
};

export function TicketsPage({ session }: { session: Session }) {
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<'board' | 'list'>(() =>
    localStorage.getItem('hub-tickets-view') === 'list' ? 'list' : 'board',
  );
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [text, setText] = useState(params.get('q') ?? '');
  const [dragOver, setDragOver] = useState<HubState | null>(null);
  const people = usePeople();
  const refresh = useTicketRefresh();
  const manager = canManageTeam(session.user.role);

  const filter = useMemo(() => {
    const f: Record<string, string> = {};
    for (const k of ['assignee', 'state', 'q']) {
      const v = params.get(k);
      if (v) f[k] = v;
    }
    return f;
  }, [params]);
  const tickets = useTickets(filter);

  const move = useMutation({
    mutationFn: ({ id, hubState }: { id: string; hubState: HubState }) =>
      api('PATCH', `/api/v1/tickets/${id}`, { hubState }),
    onSettled: (_d, _e, v) => refresh(v.id),
  });

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const switchView = (v: 'board' | 'list') => {
    setView(v);
    localStorage.setItem('hub-tickets-view', v);
  };

  const canMove = (t: Ticket) => manager || !t.assignee || t.assignee.id === session.user.id;
  const columns = hubStates.filter((s) => !filter['state'] || s === filter['state']);
  const [level, setLevel] = useState<'all' | 'parent' | 'story' | 'child'>('all');
  const list = (tickets.data ?? []).filter((t) => {
    if (level === 'all') return true;
    const l = ticketLevel(t.workItemType);
    return level === 'child' ? l === 'child' || l === 'other' : l === level;
  });

  return (
    <div className="fade-in">
      <PageHeader
        title="Tickets"
        subtitle={
          tickets.data
            ? `${String(list.length)} tickets · drag a card to change its status`
            : 'Azure DevOps and Hub tickets in one place'
        }
        actions={
          <>
            <div className="glass flex gap-1 !rounded-xl p-1" role="tablist" aria-label="View">
              <button
                type="button"
                role="tab"
                aria-selected={view === 'board'}
                onClick={() => switchView('board')}
                className={cx(
                  'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm',
                  view === 'board' ? 'bg-white/12 text-text' : 'text-text-muted',
                )}
              >
                <KanbanSquare className="size-4" aria-hidden /> Board
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'list'}
                onClick={() => switchView('list')}
                className={cx(
                  'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm',
                  view === 'list' ? 'bg-white/12 text-text' : 'text-text-muted',
                )}
              >
                <LayoutList className="size-4" aria-hidden /> List
              </button>
            </div>
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden /> New ticket
            </Button>
          </>
        }
      />

      <div className="glass mb-5 flex flex-wrap items-center gap-3 !rounded-2xl p-3">
        <div
          className="flex gap-1 rounded-xl bg-line/50 p-1"
          role="tablist"
          aria-label="Work item level"
        >
          {(
            [
              ['all', 'All'],
              ['parent', 'Features'],
              ['story', 'Stories'],
              ['child', 'Tasks & bugs'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={level === v}
              onClick={() => setLevel(v)}
              className={cx(
                'rounded-lg px-3 py-1.5 text-sm transition',
                level === v ? 'bg-brand text-white' : 'text-text-muted hover:text-text',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <form
          className="relative min-w-56 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            setFilter('q', text.trim());
          }}
        >
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-faint"
            aria-hidden
          />
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => setFilter('q', text.trim())}
            placeholder="Filter by title, area or #id"
            aria-label="Filter tickets"
            className="pl-9"
          />
        </form>
        <Select
          aria-label="Assignee"
          value={filter['assignee'] ?? ''}
          onChange={(e) => setFilter('assignee', e.target.value)}
          className="w-48!"
        >
          <option value="">Everyone</option>
          <option value="me">Assigned to me</option>
          <option value="none">Unassigned</option>
          {(people.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Status"
          value={filter['state'] ?? ''}
          onChange={(e) => setFilter('state', e.target.value)}
          className="w-40!"
        >
          <option value="">All statuses</option>
          {hubStates.map((s) => (
            <option key={s} value={s}>
              {HUB_STATE_LABEL[s]}
            </option>
          ))}
        </Select>
        {Object.keys(filter).length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setText('');
              setParams(new URLSearchParams(), { replace: true });
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {move.error && (
        <div className="mb-4">
          <Alert>{errorText(move.error)}</Alert>
        </div>
      )}
      {tickets.isPending && <Spinner />}
      {tickets.isError && <Alert>{errorText(tickets.error)}</Alert>}

      {tickets.data && list.length === 0 && (
        <div className="glass">
          <Empty icon={<KanbanSquare className="size-5" />} title="No tickets match">
            {Object.keys(filter).length
              ? 'Try clearing the filters.'
              : 'Connect Azure DevOps in Settings, or create a ticket.'}
          </Empty>
        </div>
      )}

      {tickets.data && list.length > 0 && view === 'board' && (
        <div className="-mx-4 overflow-x-auto px-4 pb-4">
          <div className="flex min-w-max gap-4">
            {columns.map((state) => {
              const items = list.filter((t) => t.hubState === state);
              return (
                <section
                  key={state}
                  aria-label={HUB_STATE_LABEL[state]}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(state);
                  }}
                  onDragLeave={() => setDragOver((s) => (s === state ? null : s))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(null);
                    const id = e.dataTransfer.getData('text/ticket');
                    const t = list.find((x) => x.id === id);
                    if (t && t.hubState !== state && canMove(t))
                      move.mutate({ id, hubState: state });
                  }}
                  className={cx(
                    'glass flex w-72 shrink-0 flex-col !rounded-3xl p-3 transition',
                    dragOver === state && 'border-accent/60 bg-accent/10',
                  )}
                >
                  <header className="mb-3 px-1">
                    <div
                      className={cx(
                        'mb-3 h-1 rounded-full bg-gradient-to-r to-transparent',
                        COLUMN_ACCENT[state],
                      )}
                    />
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold">{HUB_STATE_LABEL[state]}</h2>
                      <span className="rounded-full bg-white/8 px-2 py-0.5 text-xs text-text-muted tabular-nums">
                        {items.length}
                      </span>
                    </div>
                  </header>
                  <div className="flex max-h-[calc(100dvh-20rem)] min-h-24 flex-col gap-2.5 overflow-y-auto p-0.5">
                    {items.map((t) => (
                      <TicketCard key={t.id} ticket={t} onOpen={setOpenId} draggable={canMove(t)} />
                    ))}
                    {items.length === 0 && (
                      <p className="rounded-2xl border border-dashed border-line p-4 text-center text-xs text-text-faint">
                        Drop here
                      </p>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {tickets.data && list.length > 0 && view === 'list' && (
        <div className="glass overflow-x-auto !rounded-2xl">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-xs text-text-faint">
              <tr className="border-b border-line">
                <th className="px-4 py-3 font-medium">Ticket</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Assignee</th>
                <th className="px-4 py-3 font-medium">Due</th>
                <th className="px-4 py-3 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => (
                <tr
                  key={t.id}
                  className="cursor-pointer border-b border-line/60 last:border-0 hover:bg-white/5"
                  onClick={() => setOpenId(t.id)}
                >
                  <td className="max-w-md px-4 py-3">
                    <button
                      type="button"
                      className="block max-w-full truncate text-left font-medium hover:underline"
                      onClick={() => setOpenId(t.id)}
                    >
                      {t.title}
                    </button>
                    <span className="text-xs text-text-faint">
                      {t.adoId ? `#${String(t.adoId)}` : 'Hub'}
                      {t.areaPath ? ` · ${t.areaPath}` : ''}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <StateBadge state={t.hubState} />
                  </td>
                  <td className="px-4 py-3">
                    {t.assignee ? (
                      <span className="flex items-center gap-2">
                        <Avatar id={t.assignee.id} name={t.assignee.name} size={22} />
                        {t.assignee.name}
                      </span>
                    ) : (
                      <span className="text-text-faint">{t.adoAssignee ?? 'Unassigned'}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {t.dueDate ? (
                      <DueBadge ticket={t} />
                    ) : (
                      <span className="text-text-faint">{shortDate(null)}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-text-faint">{timeAgo(t.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <TicketDrawer id={openId} onClose={() => setOpenId(null)} session={session} />
      <NewTicketDialog open={creating} onClose={() => setCreating(false)} session={session} />
    </div>
  );
}
