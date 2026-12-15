import {
  canManageTeam,
  HUB_STATE_LABEL,
  hubStates,
  type HubState,
  type Session,
  type Ticket,
} from '@hub/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlarmClock,
  ArrowUpRight,
  CalendarClock,
  FileText,
  Paperclip,
  Trash2,
  Upload,
} from 'lucide-react';
import { type FormEvent, useRef, useState } from 'react';
import { api, errorText } from '../lib/api';
import { bytes, shortDate, STATE_TONE, timeAgo, todayIso } from '../lib/format';
import { usePeople, useTicket } from '../lib/queries';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  cx,
  Dialog,
  Drawer,
  Field,
  FigmaIcon,
  Input,
  Select,
  Spinner,
  Textarea,
} from './ui';

export function StateBadge({ state }: { state: HubState }) {
  return <Badge tone={STATE_TONE[state]}>{HUB_STATE_LABEL[state]}</Badge>;
}

export function DueBadge({
  ticket,
}: {
  ticket: Pick<Ticket, 'dueDate' | 'delayedDays' | 'hubState'>;
}) {
  if (!ticket.dueDate) return null;
  if (ticket.delayedDays > 0)
    return (
      <Badge tone="danger">
        <AlarmClock className="size-3" aria-hidden />
        {ticket.delayedDays}d late
      </Badge>
    );
  return (
    <Badge tone={ticket.hubState === 'done' ? 'neutral' : 'info'}>
      <CalendarClock className="size-3" aria-hidden />
      {shortDate(ticket.dueDate)}
    </Badge>
  );
}

export function TicketCard({
  ticket,
  onOpen,
  draggable,
}: {
  ticket: Ticket;
  onOpen: (id: string) => void;
  draggable?: boolean;
}) {
  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/ticket', ticket.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => onOpen(ticket.id)}
      className={cx(
        'glass group block w-full !rounded-2xl p-3.5 text-left transition hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[var(--shadow-float)]',
        ticket.delayedDays > 0 && 'border-danger/30',
      )}
    >
      <div className="mb-2 flex items-center gap-2 text-[11px] text-text-faint">
        {ticket.adoId ? <span className="font-mono">#{ticket.adoId}</span> : <span>Hub</span>}
        {ticket.workItemType && <span className="truncate">· {ticket.workItemType}</span>}
        {ticket.priority && <span className="ml-auto font-medium">P{ticket.priority}</span>}
      </div>
      <div className="line-clamp-2 text-sm leading-snug font-medium">{ticket.title}</div>
      <div className="mt-3 flex items-center gap-2">
        {ticket.assignee ? (
          <Avatar id={ticket.assignee.id} name={ticket.assignee.name} size={22} />
        ) : (
          <span className="text-[11px] text-text-faint">
            {ticket.adoAssignee ? `ADO: ${ticket.adoAssignee}` : 'Unassigned'}
          </span>
        )}
        {ticket.figmaUrl && (
          <FigmaIcon className="size-3.5 text-text-faint" aria-label="Has a Figma link" />
        )}
        <span className="ml-auto">
          <DueBadge ticket={ticket} />
        </span>
      </div>
    </button>
  );
}

/** Invalidates everything that shows tickets after a change. */
export function useTicketRefresh() {
  const queryClient = useQueryClient();
  return (id?: string) => {
    void queryClient.invalidateQueries({ queryKey: ['tickets'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['people'] });
    if (id) void queryClient.invalidateQueries({ queryKey: ['ticket', id] });
  };
}

export function TicketDrawer({
  id,
  onClose,
  session,
}: {
  id: string | null;
  onClose: () => void;
  session: Session;
}) {
  const ticket = useTicket(id);
  const people = usePeople();
  const refresh = useTicketRefresh();
  const fileRef = useRef<HTMLInputElement>(null);
  const [noteKind, setNoteKind] = useState<'note' | 'follow_up'>('note');
  const [note, setNote] = useState('');
  const [remindOn, setRemindOn] = useState('');
  const [figma, setFigma] = useState<string | null>(null);
  const manager = canManageTeam(session.user.role);

  const update = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api('PATCH', `/api/v1/tickets/${id ?? ''}`, body),
    onSuccess: () => {
      refresh(id ?? undefined);
      setFigma(null);
    },
  });
  const addNote = useMutation({
    mutationFn: () =>
      api('POST', `/api/v1/tickets/${id ?? ''}/notes`, {
        kind: noteKind,
        body: note,
        remindOn: noteKind === 'follow_up' && remindOn ? remindOn : null,
      }),
    onSuccess: () => {
      setNote('');
      setRemindOn('');
      refresh(id ?? undefined);
    },
  });
  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return api('POST', `/api/v1/tickets/${id ?? ''}/attachments`, form);
    },
    onSuccess: () => refresh(id ?? undefined),
  });
  const removeFile = useMutation({
    mutationFn: (attId: string) => api('DELETE', `/api/v1/tickets/attachments/${attId}`),
    onSuccess: () => refresh(id ?? undefined),
  });

  const t = ticket.data;
  const canEdit = Boolean(t && (manager || !t.assignee || t.assignee.id === session.user.id));
  const error = update.error ?? addNote.error ?? upload.error ?? removeFile.error;

  function submitNote(e: FormEvent) {
    e.preventDefault();
    if (note.trim()) addNote.mutate();
  }

  return (
    <Drawer open={Boolean(id)} onClose={onClose} title={t ? t.title : 'Ticket'}>
      {ticket.isPending && <Spinner />}
      {ticket.isError && <Alert>{errorText(ticket.error)}</Alert>}
      {t && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
            <StateBadge state={t.hubState} />
            <DueBadge ticket={t} />
            {t.adoId && <span className="font-mono">#{t.adoId}</span>}
            {t.workItemType && <span>{t.workItemType}</span>}
            {t.adoState && <Badge>ADO: {t.adoState}</Badge>}
            {t.url && (
              <a
                href={t.url}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-auto inline-flex items-center gap-1 text-accent hover:underline"
              >
                Open in Azure <ArrowUpRight className="size-3" aria-hidden />
              </a>
            )}
          </div>
          {error && <Alert>{errorText(error)}</Alert>}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Status">
              {(fid) => (
                <Select
                  id={fid}
                  value={t.hubState}
                  disabled={!canEdit || update.isPending}
                  onChange={(e) => update.mutate({ hubState: e.target.value })}
                >
                  {hubStates.map((s) => (
                    <option key={s} value={s}>
                      {HUB_STATE_LABEL[s]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Assignee">
              {(fid) => (
                <Select
                  id={fid}
                  value={t.assignee?.id ?? ''}
                  disabled={!canEdit || update.isPending}
                  onChange={(e) => update.mutate({ assigneeId: e.target.value || null })}
                >
                  <option value="">Unassigned</option>
                  {(manager
                    ? (people.data ?? []).filter((p) => p.active)
                    : (people.data ?? []).filter(
                        (p) => p.id === session.user.id || p.id === t.assignee?.id,
                      )
                  ).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.onLeaveToday ? ' (on leave)' : ''}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Due date">
              {(fid) => (
                <Input
                  id={fid}
                  type="date"
                  value={t.dueDate ?? ''}
                  disabled={!canEdit}
                  onChange={(e) => update.mutate({ dueDate: e.target.value || null })}
                />
              )}
            </Field>
            <Field label="Priority">
              {(fid) => (
                <Select
                  id={fid}
                  value={t.priority ?? ''}
                  disabled={!canEdit}
                  onChange={(e) =>
                    update.mutate({ priority: e.target.value ? Number(e.target.value) : null })
                  }
                >
                  <option value="">None</option>
                  {[1, 2, 3, 4].map((p) => (
                    <option key={p} value={p}>
                      P{p}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>

          <div>
            <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wide text-text-muted uppercase">
              <FigmaIcon className="size-3.5" aria-hidden /> Figma
            </h3>
            {figma === null && t.figmaUrl ? (
              <div className="glass flex items-center gap-3 !rounded-xl p-3 text-sm">
                <a
                  href={t.figmaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 truncate text-accent hover:underline"
                >
                  {t.figmaUrl}
                </a>
                {canEdit && (
                  <Button size="sm" variant="ghost" onClick={() => setFigma(t.figmaUrl ?? '')}>
                    Change
                  </Button>
                )}
              </div>
            ) : canEdit ? (
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  update.mutate({ figmaUrl: figma?.trim() ? figma.trim() : null });
                }}
              >
                <Input
                  placeholder="Paste the figma.com link to the screens"
                  value={figma ?? ''}
                  onChange={(e) => setFigma(e.target.value)}
                  aria-label="Figma link"
                />
                <Button type="submit" loading={update.isPending}>
                  Save
                </Button>
              </form>
            ) : (
              <p className="text-sm text-text-faint">No Figma link yet.</p>
            )}
          </div>

          {t.description && (
            <div>
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-text-muted uppercase">
                Description
              </h3>
              {/* Azure descriptions are HTML: shown as plain text only, never rendered as markup. */}
              <p className="glass max-h-56 overflow-y-auto !rounded-xl p-3 text-sm whitespace-pre-wrap text-text-muted">
                {t.description
                  .replace(/<[^>]+>/g, ' ')
                  .replace(/&nbsp;/g, ' ')
                  .replace(/\s{3,}/g, '\n\n')
                  .trim()}
              </p>
            </div>
          )}

          <div>
            <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wide text-text-muted uppercase">
              <Paperclip className="size-3.5" aria-hidden /> Files
            </h3>
            <ul className="space-y-2">
              {t.attachments.map((a) => (
                <li key={a.id} className="glass flex items-center gap-3 !rounded-xl p-2.5 text-sm">
                  <FileText className="size-4 text-text-faint" aria-hidden />
                  <a
                    href={`/api/v1/tickets/attachments/${a.id}`}
                    className="flex-1 truncate hover:underline"
                  >
                    {a.fileName}
                  </a>
                  <span className="text-xs text-text-faint">{bytes(a.size)}</span>
                  {(manager || a.uploadedBy.id === session.user.id) && (
                    <button
                      type="button"
                      className="rounded p-1 text-text-faint hover:text-danger"
                      aria-label={`Delete ${a.fileName}`}
                      onClick={() => removeFile.mutate(a.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              accept="image/*,.pdf,.txt,.csv,.zip,.docx,.xlsx,.pptx"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) upload.mutate(file);
                e.target.value = '';
              }}
            />
            <Button
              size="sm"
              className="mt-2"
              onClick={() => fileRef.current?.click()}
              loading={upload.isPending}
            >
              <Upload className="size-3.5" aria-hidden /> Attach a file
            </Button>
            <p className="mt-1 text-[11px] text-text-faint">
              Images, PDF, Office, text or zip · up to 20 MB
            </p>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-text-muted uppercase">
              Notes & follow-ups
            </h3>
            <form onSubmit={submitNote} className="glass space-y-2 !rounded-xl p-3">
              <div className="flex gap-1" role="radiogroup" aria-label="Kind">
                {(['note', 'follow_up'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={noteKind === k}
                    onClick={() => setNoteKind(k)}
                    className={cx(
                      'rounded-lg px-2.5 py-1 text-xs font-medium',
                      noteKind === k
                        ? 'bg-accent/20 text-accent'
                        : 'text-text-muted hover:bg-white/8',
                    )}
                  >
                    {k === 'note' ? 'Note' : 'Follow-up'}
                  </button>
                ))}
              </div>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={noteKind === 'note' ? 'Add an update…' : 'What needs following up?'}
                aria-label="Note"
                className="min-h-16"
              />
              <div className="flex items-center gap-2">
                {noteKind === 'follow_up' && (
                  <Input
                    type="date"
                    min={todayIso()}
                    value={remindOn}
                    onChange={(e) => setRemindOn(e.target.value)}
                    aria-label="Remind me on"
                    className="max-w-44"
                  />
                )}
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  className="ml-auto"
                  loading={addNote.isPending}
                  disabled={!note.trim()}
                >
                  Add
                </Button>
              </div>
            </form>
            <ol className="mt-3 space-y-3">
              {t.notes.map((n) => (
                <li key={n.id} className="flex gap-3">
                  <Avatar id={n.author.id} name={n.author.name} size={26} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs text-text-faint">
                      <span className="font-medium text-text-muted">{n.author.name}</span>
                      {n.kind === 'follow_up' && (
                        <Badge tone="warning">
                          Follow-up{n.remindOn ? ` · ${shortDate(n.remindOn)}` : ''}
                        </Badge>
                      )}
                      <span>{timeAgo(n.createdAt)}</span>
                    </div>
                    <p
                      className={cx(
                        'mt-0.5 text-sm whitespace-pre-wrap',
                        n.kind === 'state_change' && 'text-text-faint italic',
                      )}
                    >
                      {n.body}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Drawer>
  );
}

export function NewTicketDialog({
  open,
  onClose,
  session,
}: {
  open: boolean;
  onClose: () => void;
  session: Session;
}) {
  const people = usePeople();
  const refresh = useTicketRefresh();
  const manager = canManageTeam(session.user.role);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assigneeId, setAssigneeId] = useState(manager ? '' : session.user.id);
  const [dueDate, setDueDate] = useState('');
  const create = useMutation({
    mutationFn: () =>
      api('POST', '/api/v1/tickets', {
        title,
        ...(description.trim() ? { description } : {}),
        assigneeId: assigneeId || null,
        dueDate: dueDate || null,
      }),
    onSuccess: () => {
      refresh();
      setTitle('');
      setDescription('');
      setDueDate('');
      onClose();
    },
  });
  return (
    <Dialog open={open} onClose={onClose} title="New ticket">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <p className="text-xs text-text-muted">
          For work that is not in Azure DevOps yet. Azure tickets arrive by themselves after a sync.
        </p>
        {create.error && <Alert>{errorText(create.error)}</Alert>}
        <Field label="Title">
          {(id) => (
            <Input
              id={id}
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}
        </Field>
        <Field label="Details (optional)">
          {(id) => (
            <Textarea
              id={id}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Assignee">
            {(id) => (
              <Select id={id} value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                <option value="">Unassigned</option>
                {(manager
                  ? (people.data ?? []).filter((p) => p.active)
                  : (people.data ?? []).filter((p) => p.id === session.user.id)
                ).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Due date">
            {(id) => (
              <Input
                id={id}
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={create.isPending}>
            Create ticket
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
