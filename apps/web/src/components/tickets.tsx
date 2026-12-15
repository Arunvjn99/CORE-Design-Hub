import {
  canManageTeam,
  HUB_STATE_LABEL,
  hubStates,
  type HubState,
  type Session,
  type Ticket,
  type TicketDetail,
} from '@hub/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlarmClock,
  ArrowUpRight,
  CalendarClock,
  FileText,
  Lock,
  Paperclip,
  Sparkles,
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
  const error = update.error ?? upload.error ?? removeFile.error;

  return (
    <Drawer open={Boolean(id)} onClose={onClose} title={t ? t.title : 'Ticket'}>
      {ticket.isPending && <Spinner />}
      {ticket.isError && <Alert>{errorText(ticket.error)}</Alert>}
      {t && (
        <div className="space-y-6">
          <AiSummary ticketId={t.id} />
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

          <TaskDiscussion ticket={t} session={session} onChanged={() => refresh(t.id)} />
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

/** One-click AI summary of a task (Groq, set up by an admin in Settings). */
function AiSummary({ ticketId }: { ticketId: string }) {
  const summarize = useMutation({
    mutationFn: () => api<{ summary: string }>('POST', `/api/v1/ai/tickets/${ticketId}/summary`),
  });
  return (
    <div>
      {!summarize.data && (
        <Button size="sm" onClick={() => summarize.mutate()} loading={summarize.isPending}>
          <Sparkles className="size-3.5 text-accent" aria-hidden /> Summarise with AI
        </Button>
      )}
      {summarize.error && (
        <p className="mt-2 text-xs text-warning" role="status">
          {errorText(summarize.error)}
        </p>
      )}
      {summarize.data && (
        <div className="glass !rounded-xl border-accent/30 p-3" aria-live="polite">
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-accent">
            <Sparkles className="size-3.5" aria-hidden /> AI summary
            <button
              type="button"
              className="ml-auto text-text-faint hover:text-text"
              onClick={() => summarize.mutate()}
            >
              Refresh
            </button>
          </div>
          <p className="text-sm whitespace-pre-wrap text-text-muted">{summarize.data.summary}</p>
          <p className="mt-1 text-[10px] text-text-faint">AI can be wrong. Check before acting.</p>
        </div>
      )}
    </div>
  );
}

type Tab = 'comments' | 'notes';

/** Shared comments (with follow-ups and state history) and private notes only you can read. */
function TaskDiscussion({
  ticket: t,
  session,
  onChanged,
}: {
  ticket: TicketDetail;
  session: Session;
  onChanged: () => void;
}) {
  const [tab, setTab] = useState<Tab>('comments');
  const [kind, setKind] = useState<'comment' | 'follow_up'>('comment');
  const [text, setText] = useState('');
  const [remindOn, setRemindOn] = useState('');
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const manager = canManageTeam(session.user.role);
  const shared = t.notes.filter((n) => !n.private);
  const mine = t.notes.filter((n) => n.private);
  const list = tab === 'comments' ? shared : mine;

  const add = useMutation({
    mutationFn: () =>
      api('POST', `/api/v1/tickets/${t.id}/notes`, {
        kind: tab === 'notes' ? 'note' : kind,
        body: text,
        remindOn: tab === 'comments' && kind === 'follow_up' && remindOn ? remindOn : null,
      }),
    onSuccess: () => {
      setText('');
      setRemindOn('');
      onChanged();
    },
  });
  const save = useMutation({
    mutationFn: (e: { id: string; body: string }) =>
      api('PATCH', `/api/v1/tickets/${t.id}/notes/${e.id}`, { body: e.body }),
    onSuccess: () => {
      setEditing(null);
      onChanged();
    },
  });
  const remove = useMutation({
    mutationFn: (noteId: string) => api('DELETE', `/api/v1/tickets/${t.id}/notes/${noteId}`),
    onSuccess: onChanged,
  });
  const error = add.error ?? save.error ?? remove.error;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (text.trim()) add.mutate();
  }

  const tabBtn = (key: Tab, label: string, count: number) => (
    <button
      key={key}
      type="button"
      role="tab"
      id={`tab-${key}`}
      aria-selected={tab === key}
      aria-controls="discussion-panel"
      onClick={() => setTab(key)}
      className={cx(
        'rounded-lg px-3 py-1.5 text-xs font-semibold',
        tab === key ? 'bg-accent/20 text-accent' : 'text-text-muted hover:bg-white/8',
      )}
    >
      {label} <span className="opacity-60">{count}</span>
    </button>
  );

  return (
    <div>
      <div className="mb-2 flex items-center gap-1" role="tablist" aria-label="Discussion">
        {tabBtn('comments', 'Comments', shared.filter((n) => n.kind !== 'state_change').length)}
        {tabBtn('notes', 'My notes', mine.length)}
      </div>
      <div id="discussion-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {error && <Alert>{errorText(error)}</Alert>}
        <form onSubmit={submit} className="glass space-y-2 !rounded-xl p-3">
          {tab === 'comments' ? (
            <div className="flex gap-1" role="radiogroup" aria-label="Kind">
              {(['comment', 'follow_up'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => setKind(k)}
                  className={cx(
                    'rounded-lg px-2.5 py-1 text-xs font-medium',
                    kind === k ? 'bg-accent/20 text-accent' : 'text-text-muted hover:bg-white/8',
                  )}
                >
                  {k === 'comment' ? 'Comment' : 'Follow-up'}
                </button>
              ))}
            </div>
          ) : (
            <p className="flex items-center gap-1.5 text-[11px] text-text-faint">
              <Lock className="size-3" aria-hidden /> Only you can see your notes.
            </p>
          )}
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              tab === 'notes'
                ? 'A private note to yourself…'
                : kind === 'comment'
                  ? 'Write a comment for the team…'
                  : 'What needs following up?'
            }
            aria-label={tab === 'notes' ? 'Private note' : 'Comment'}
            className="min-h-16"
          />
          <div className="flex items-center gap-2">
            {tab === 'comments' && kind === 'follow_up' && (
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
              loading={add.isPending}
              disabled={!text.trim()}
            >
              {tab === 'notes' ? 'Save note' : 'Post'}
            </Button>
          </div>
        </form>
        {list.length === 0 && (
          <p className="mt-3 text-sm text-text-faint">
            {tab === 'notes' ? 'No private notes yet.' : 'No comments yet. Start the conversation.'}
          </p>
        )}
        <ol className="mt-3 space-y-3">
          {list.map((n) => {
            const own = n.author.id === session.user.id;
            const canDelete = n.kind !== 'state_change' && (own || (manager && !n.private));
            return (
              <li key={n.id} className="group flex gap-3">
                <Avatar id={n.author.id} name={n.author.name} size={26} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-text-faint">
                    <span className="font-medium text-text-muted">{n.author.name}</span>
                    {n.kind === 'follow_up' && (
                      <Badge tone="warning">
                        Follow-up{n.remindOn ? ` · ${shortDate(n.remindOn)}` : ''}
                      </Badge>
                    )}
                    <span>{timeAgo(n.createdAt)}</span>
                    {n.editedAt && <span>(edited)</span>}
                    <span className="ml-auto flex gap-2 opacity-70 group-hover:opacity-100">
                      {own && n.kind !== 'state_change' && (
                        <button
                          type="button"
                          className="hover:text-text"
                          onClick={() => setEditing({ id: n.id, body: n.body })}
                        >
                          Edit
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          className="hover:text-danger"
                          onClick={() => {
                            if (window.confirm('Delete this for everyone who can see it?'))
                              remove.mutate(n.id);
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </span>
                  </div>
                  {editing?.id === n.id ? (
                    <form
                      className="mt-1 space-y-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (editing.body.trim()) save.mutate(editing);
                      }}
                    >
                      <Textarea
                        value={editing.body}
                        onChange={(e) => setEditing({ id: n.id, body: e.target.value })}
                        aria-label="Edit"
                        className="min-h-16"
                      />
                      <div className="flex justify-end gap-2">
                        <Button size="sm" onClick={() => setEditing(null)}>
                          Cancel
                        </Button>
                        <Button size="sm" variant="primary" type="submit" loading={save.isPending}>
                          Save
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <p
                      className={cx(
                        'mt-0.5 text-sm whitespace-pre-wrap',
                        n.kind === 'state_change' && 'text-text-faint italic',
                      )}
                    >
                      {n.body}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
