import {
  canManageTeam,
  HUB_STATE_LABEL,
  hubStates,
  type HubState,
  type Session,
  type Ticket,
  type TicketDetail,
  ticketLevel,
} from '@hub/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlarmClock,
  ArrowUpRight,
  BookOpen,
  Bug,
  CornerDownRight,
  GitBranch,
  Layers,
  ListChecks,
  MessageSquare,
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
import { Progress } from './widgets';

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

/** Work item type with its level: parent (Epic/Feature), story (PBI) or child (Task/Bug). */
export function TypeBadge({ type, small }: { type: string | null; small?: boolean }) {
  if (!type) return null;
  const level = ticketLevel(type);
  const bug = type.toLowerCase() === 'bug';
  const look = bug
    ? { cls: 'bg-accent-3/15 text-accent-3', Icon: Bug }
    : level === 'parent'
      ? { cls: 'bg-accent/15 text-accent', Icon: Layers }
      : level === 'story'
        ? { cls: 'bg-accent-2/15 text-accent-2', Icon: BookOpen }
        : { cls: 'bg-line text-text-muted', Icon: ListChecks };
  return (
    <span
      className={cx(
        'inline-flex max-w-full items-center gap-1 rounded-md font-medium',
        small ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-xs',
        look.cls,
      )}
      title={level === 'parent' ? 'Parent item' : level === 'child' ? 'Child item' : type}
    >
      <look.Icon className={small ? 'size-3' : 'size-3.5'} aria-hidden />
      <span className="truncate">{type}</span>
    </span>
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
        <TypeBadge type={ticket.workItemType} small />
        {ticket.priority && <span className="ml-auto font-medium">P{ticket.priority}</span>}
      </div>
      <div className="line-clamp-2 text-sm leading-snug font-medium">{ticket.title}</div>
      {ticket.parent && (
        <div className="mt-1.5 flex items-center gap-1 truncate text-[11px] text-text-faint">
          <CornerDownRight className="size-3 shrink-0" aria-hidden />
          <span className="truncate">
            {ticket.parent.type ?? 'Parent'} #{ticket.parent.adoId}
            {ticket.parent.title ? ` · ${ticket.parent.title}` : ''}
          </span>
        </div>
      )}
      {ticket.children.total > 0 && (
        <div className="mt-2 flex items-center gap-2">
          <GitBranch className="size-3 shrink-0 text-text-faint" aria-hidden />
          <div className="flex-1">
            <Progress value={ticket.children.done} max={ticket.children.total} hue="cyan" />
          </div>
          <span className="text-[11px] text-text-faint tabular-nums">
            {ticket.children.done}/{ticket.children.total}
          </span>
        </div>
      )}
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
  id: openId,
  onClose,
  session,
}: {
  id: string | null;
  onClose: () => void;
  session: Session;
}) {
  // Moving to a parent or child inside the drawer; reset whenever another ticket is opened.
  const [jump, setJump] = useState<{ from: string | null; to: string } | null>(null);
  const id = jump && jump.from === openId ? jump.to : openId;
  const goTo = (to: string) => setJump({ from: openId, to });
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
          <Hierarchy t={t} onOpen={goTo} />
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
            <StateBadge state={t.hubState} />
            <DueBadge ticket={t} />
            {t.adoId && <span className="font-mono">#{t.adoId}</span>}
            <TypeBadge type={t.workItemType} />
            {t.adoState && <Badge>ADO: {t.adoState}</Badge>}
            {t.sprint && <Badge>{t.sprint}</Badge>}
            {t.boardColumn && t.boardColumn !== t.adoState && <Badge>Board: {t.boardColumn}</Badge>}
            {t.severity && <Badge tone="danger">{t.severity}</Badge>}
            {t.effort !== null && <Badge>Effort {t.effort}</Badge>}
            {t.commentCount > 0 && (
              <span className="inline-flex items-center gap-1" title="Comments in Azure">
                <MessageSquare className="size-3.5" aria-hidden /> {t.commentCount}
              </span>
            )}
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

/** Parent above, children below, so a story's tasks (or a feature's stories) are one click away. */
function Hierarchy({ t, onOpen }: { t: TicketDetail; onOpen: (id: string) => void }) {
  if (!t.parent && t.childItems.length === 0) return null;
  const parentUrl =
    t.parent && t.url ? t.url.replace(/\/edit\/\d+$/, `/edit/${String(t.parent.adoId)}`) : null;
  const done = t.childItems.filter((c) => c.hubState === 'done').length;
  return (
    <div className="glass space-y-3 !rounded-2xl p-4">
      {t.parent && (
        <div>
          <div className="mb-1.5 text-[11px] font-semibold tracking-wide text-text-muted uppercase">
            Parent
          </div>
          {t.parentId ? (
            <button
              type="button"
              onClick={() => t.parentId && onOpen(t.parentId)}
              className="flex w-full items-center gap-2 rounded-xl p-2 text-left text-sm transition hover:bg-line/60"
            >
              <TypeBadge type={t.parent.type} small />
              <span className="font-mono text-xs text-text-faint">#{t.parent.adoId}</span>
              <span className="flex-1 truncate font-medium">{t.parent.title ?? 'Parent item'}</span>
            </button>
          ) : (
            <a
              href={parentUrl ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-xl p-2 text-sm transition hover:bg-line/60"
              title="Not in the design area — opens in Azure DevOps"
            >
              <TypeBadge type={t.parent.type} small />
              <span className="font-mono text-xs text-text-faint">#{t.parent.adoId}</span>
              <span className="flex-1 truncate font-medium">{t.parent.title ?? 'Parent item'}</span>
              <ArrowUpRight className="size-3.5 text-text-faint" aria-hidden />
            </a>
          )}
        </div>
      )}
      {t.childItems.length > 0 && (
        <div>
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold tracking-wide text-text-muted uppercase">
            Children
            <span className="ml-auto font-normal normal-case tabular-nums">
              {done}/{t.childItems.length} done
            </span>
          </div>
          <Progress value={done} max={t.childItems.length} hue="cyan" />
          <ul className="mt-2 space-y-0.5">
            {t.childItems.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onOpen(c.id)}
                  className="flex w-full items-center gap-2 rounded-xl p-2 text-left text-sm transition hover:bg-line/60"
                >
                  <TypeBadge type={c.workItemType} small />
                  <span
                    className={cx(
                      'flex-1 truncate',
                      c.hubState === 'done' && 'text-text-faint line-through',
                    )}
                  >
                    {c.title}
                  </span>
                  <StateBadge state={c.hubState} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
