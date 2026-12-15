import { canManageTeam, type Leave, type Session } from '@hub/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import { useState } from 'react';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardTitle,
  cx,
  Dialog,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  Textarea,
} from '../components/ui';
import { api, errorText } from '../lib/api';
import { addDays, shortDate, todayIso } from '../lib/format';
import { useLeave } from '../lib/queries';

const KIND_LABEL: Record<Leave['kind'], string> = {
  annual: 'Annual',
  sick: 'Sick',
  comp_off: 'Comp-off',
  other: 'Other',
};
const STATUS_TONE = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
} as const;

const monthStart = (iso: string) => `${iso.slice(0, 8)}01`;
const monthLabel = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
function shiftMonth(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00`);
  d.setMonth(d.getMonth() + n, 1);
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

export function LeavePage({ session }: { session: Session }) {
  const queryClient = useQueryClient();
  const manager = canManageTeam(session.user.role);
  const [month, setMonth] = useState(monthStart(todayIso()));
  const [requesting, setRequesting] = useState(false);
  // Grid: Monday before the 1st through 6 weeks.
  const first = new Date(`${month}T00:00:00`);
  const gridStart = addDays(month, -((first.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const gridEnd = days[41] ?? month;
  const leave = useLeave(gridStart, gridEnd);
  const upcoming = useLeave(todayIso(), addDays(todayIso(), 365));

  const refresh = () =>
    void queryClient
      .invalidateQueries({ queryKey: ['leave'] })
      .then(() => queryClient.invalidateQueries({ queryKey: ['dashboard'] }));
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approved' | 'rejected' }) =>
      api('POST', `/api/v1/leave/${id}/decision`, { decision }),
    onSuccess: refresh,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api('POST', `/api/v1/leave/${id}/cancel`),
    onSuccess: refresh,
  });

  const shown = (leave.data ?? []).filter((l) => l.status === 'approved' || l.status === 'pending');
  const pending = (upcoming.data ?? []).filter((l) => l.status === 'pending');
  const mine = (upcoming.data ?? []).filter(
    (l) => l.user.id === session.user.id && l.status !== 'cancelled',
  );

  return (
    <div className="fade-in">
      <PageHeader
        title="Leave & availability"
        subtitle="Who is away, and when"
        actions={
          <Button variant="primary" onClick={() => setRequesting(true)}>
            <Plus className="size-4" aria-hidden /> Request leave
          </Button>
        }
      />
      {(decide.error ?? cancel.error) && (
        <div className="mb-4">
          <Alert>{errorText(decide.error ?? cancel.error)}</Alert>
        </div>
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_22rem]">
        <Card>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{monthLabel(month)}</h2>
            <div className="flex gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setMonth(shiftMonth(month, -1))}
                aria-label="Previous month"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setMonth(monthStart(todayIso()))}>
                Today
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setMonth(shiftMonth(month, 1))}
                aria-label="Next month"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
          {leave.isPending ? (
            <Spinner />
          ) : (
            <div
              className="grid grid-cols-7 gap-1.5"
              role="grid"
              aria-label={`Leave in ${monthLabel(month)}`}
            >
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                <div
                  key={d}
                  role="columnheader"
                  className="pb-1 text-center text-[11px] font-medium text-text-faint"
                >
                  {d}
                </div>
              ))}
              {days.map((day) => {
                const away = shown.filter((l) => l.startDate <= day && l.endDate >= day);
                const inMonth = day.slice(0, 7) === month.slice(0, 7);
                const weekend = [5, 6].includes((new Date(`${day}T00:00:00`).getDay() + 6) % 7);
                return (
                  <div
                    key={day}
                    role="gridcell"
                    aria-label={`${shortDate(day)}: ${away.length ? away.map((l) => l.user.name).join(', ') : 'everyone in'}`}
                    className={cx(
                      'min-h-20 rounded-xl border border-line p-1.5 text-xs',
                      !inMonth && 'opacity-35',
                      weekend && 'bg-white/[0.02]',
                      day === todayIso() && 'border-accent/60 bg-accent/10',
                    )}
                  >
                    <div
                      className={cx(
                        'mb-1 font-medium',
                        day === todayIso() ? 'text-accent' : 'text-text-muted',
                      )}
                    >
                      {Number(day.slice(8))}
                    </div>
                    <div className="space-y-0.5">
                      {away.slice(0, 3).map((l) => (
                        <div
                          key={l.id}
                          className={cx(
                            'truncate rounded-md px-1 py-0.5 text-[10px]',
                            l.status === 'pending'
                              ? 'border border-dashed border-warning/50 text-warning'
                              : 'bg-accent/20 text-text',
                          )}
                          title={`${l.user.name} · ${KIND_LABEL[l.kind]}${l.status === 'pending' ? ' (pending)' : ''}`}
                        >
                          {l.user.name.split(' ')[0]}
                        </div>
                      ))}
                      {away.length > 3 && (
                        <div className="text-[10px] text-text-faint">+{away.length - 3}</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <p className="mt-3 flex items-center gap-4 text-[11px] text-text-faint">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded bg-accent/40" /> Approved
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded border border-dashed border-warning" /> Pending
            </span>
          </p>
        </Card>

        <div className="space-y-6">
          {manager && (
            <Card>
              <CardTitle>Waiting for approval</CardTitle>
              {pending.length === 0 ? (
                <p className="text-sm text-text-faint">No requests waiting.</p>
              ) : (
                <ul className="space-y-3">
                  {pending.map((l) => (
                    <li key={l.id} className="glass !rounded-xl p-3">
                      <div className="flex items-center gap-2">
                        <Avatar id={l.user.id} name={l.user.name} size={26} />
                        <span className="flex-1 truncate text-sm font-medium">{l.user.name}</span>
                        <Badge>{KIND_LABEL[l.kind]}</Badge>
                      </div>
                      <p className="mt-2 text-xs text-text-muted">
                        {shortDate(l.startDate)} – {shortDate(l.endDate)}
                        {l.note ? ` · ${l.note}` : ''}
                      </p>
                      <div className="mt-3 flex gap-2">
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => decide.mutate({ id: l.id, decision: 'approved' })}
                          disabled={decide.isPending}
                        >
                          <Check className="size-3.5" aria-hidden /> Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => decide.mutate({ id: l.id, decision: 'rejected' })}
                          disabled={decide.isPending}
                        >
                          <X className="size-3.5" aria-hidden /> Reject
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          <Card>
            <CardTitle>My requests</CardTitle>
            {mine.length === 0 ? (
              <p className="text-sm text-text-faint">Nothing planned.</p>
            ) : (
              <ul className="space-y-2">
                {mine.map((l) => (
                  <li key={l.id} className="flex items-center gap-2 text-sm">
                    <span className="flex-1">
                      {shortDate(l.startDate)} – {shortDate(l.endDate)}{' '}
                      <span className="text-text-faint">· {KIND_LABEL[l.kind]}</span>
                    </span>
                    <Badge tone={STATUS_TONE[l.status]}>{l.status}</Badge>
                    {(l.status === 'pending' || l.status === 'approved') && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => cancel.mutate(l.id)}
                        aria-label="Cancel request"
                      >
                        <X className="size-3.5" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      <RequestLeave open={requesting} onClose={() => setRequesting(false)} onDone={refresh} />
    </div>
  );
}

function RequestLeave({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [kind, setKind] = useState<Leave['kind']>('annual');
  const [startDate, setStart] = useState(todayIso());
  const [endDate, setEnd] = useState(todayIso());
  const [note, setNote] = useState('');
  const create = useMutation({
    mutationFn: () =>
      api('POST', '/api/v1/leave', { kind, startDate, endDate, ...(note.trim() ? { note } : {}) }),
    onSuccess: () => {
      onDone();
      setNote('');
      onClose();
    },
  });
  return (
    <Dialog open={open} onClose={onClose} title="Request leave">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        {create.error && <Alert>{errorText(create.error)}</Alert>}
        <Field label="Type">
          {(id) => (
            <Select id={id} value={kind} onChange={(e) => setKind(e.target.value as Leave['kind'])}>
              {Object.entries(KIND_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="From">
            {(id) => (
              <Input
                id={id}
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  setStart(e.target.value);
                  if (e.target.value > endDate) setEnd(e.target.value);
                }}
              />
            )}
          </Field>
          <Field label="To">
            {(id) => (
              <Input
                id={id}
                type="date"
                required
                min={startDate}
                value={endDate}
                onChange={(e) => setEnd(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label="Note (optional)">
          {(id) => (
            <Textarea
              id={id}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="min-h-16"
            />
          )}
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={create.isPending}>
            Send request
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
