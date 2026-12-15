import {
  APP_NAMES,
  canManageTeam,
  type Member,
  type MemberSuggestion,
  type Role,
  type Session,
} from '@hub/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MailPlus, Palmtree, Pencil, Search, Sparkles, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardTitle,
  Dialog,
  Empty,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  cx,
} from '../components/ui';
import { api, errorText } from '../lib/api';
import { shortDate, timeAgo } from '../lib/format';
import { keys, useMemberSuggestions, usePeople } from '../lib/queries';

const ROLE_TONE: Record<Role, 'accent' | 'info' | 'neutral'> = {
  admin: 'accent',
  head: 'info',
  member: 'neutral',
};
const ROLE_LABEL: Record<Role, string> = { admin: 'Admin', head: 'Design head', member: 'Member' };
type Filter = 'all' | Member['status'];
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Everyone' },
  { key: 'active', label: 'Active' },
  { key: 'invited', label: 'Invited' },
  { key: 'off', label: 'Turned off' },
];

/** Name guessed from an email: "anu.k@x.com" → "Anu K". */
const nameFromEmail = (email: string) =>
  (email.split('@')[0] ?? '')
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w[0]?.toUpperCase() + w.slice(1))
    .join(' ');

type Editing =
  { mode: 'add'; prefill?: { email: string; name: string } } | { mode: 'edit'; member: Member };

export function TeamPage({ session }: { session: Session }) {
  const people = usePeople();
  const manager = canManageTeam(session.user.role);
  const suggestions = useMemberSuggestions(manager);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const list = people.data ?? [];
  const active = list.filter((p) => p.status === 'active');
  const away = active.filter((p) => p.onLeaveToday).length;
  const needle = q.trim().toLowerCase();
  const shown = list.filter(
    (p) =>
      (filter === 'all' || p.status === filter) &&
      (!needle ||
        [p.name, p.email, p.title ?? '', ...p.skills].some((v) =>
          v.toLowerCase().includes(needle),
        )),
  );
  const count = (f: Filter) =>
    f === 'all' ? list.length : list.filter((p) => p.status === f).length;

  return (
    <div className="fade-in">
      <PageHeader
        title="Team"
        subtitle={
          people.data
            ? `${String(active.length)} active · ${String(active.length - away)} available today · ${String(count('invited'))} invited`
            : 'The design team'
        }
        actions={
          manager && (
            <Button variant="primary" onClick={() => setEditing({ mode: 'add' })}>
              <UserPlus className="size-4" aria-hidden /> Add member
            </Button>
          )
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filter people">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={cx(
                'rounded-xl px-3 py-1.5 text-xs font-semibold transition',
                filter === f.key
                  ? 'bg-accent/20 text-accent'
                  : 'glass text-text-muted hover:text-text',
              )}
            >
              {f.label} <span className="opacity-60">{count(f.key)}</span>
            </button>
          ))}
        </div>
        <label className="relative ml-auto w-full sm:w-64">
          <span className="sr-only">Search people</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-faint"
            aria-hidden
          />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name, email, skill…"
            className="pl-9"
          />
        </label>
      </div>

      {manager && suggestions.data && suggestions.data.length > 0 && (
        <Suggestions
          items={suggestions.data}
          onAdd={(s) =>
            setEditing({ mode: 'add', prefill: { email: s.email, name: nameFromEmail(s.email) } })
          }
        />
      )}

      {people.isPending && <Spinner />}
      {people.isError && <Alert>{errorText(people.error)}</Alert>}
      {people.data && shown.length === 0 && (
        <div className="glass">
          <Empty icon={<Users className="size-5" />} title="No one matches">
            {manager ? 'Add teammates with “Add member”.' : 'Try another filter.'}
          </Empty>
        </div>
      )}
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((p) => {
          const load = Math.min(100, Math.round((p.openTickets / 4) * 100));
          return (
            <li
              key={p.id}
              className={cx(
                'glass relative overflow-hidden p-5',
                p.status === 'off' && 'opacity-55',
              )}
            >
              <div
                className="pointer-events-none absolute -top-20 -right-20 size-40 rounded-full bg-accent/15 blur-2xl"
                aria-hidden
              />
              <div className="flex items-start gap-4">
                <Avatar id={p.id} name={p.name} size={48} away={p.onLeaveToday} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate font-semibold">{p.name}</h2>
                    {p.id === session.user.id && (
                      <span className="text-xs text-text-faint">(you)</span>
                    )}
                  </div>
                  <p className="truncate text-sm text-text-muted">{p.title ?? p.email}</p>
                  {p.title && <p className="truncate text-xs text-text-faint">{p.email}</p>}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge tone={ROLE_TONE[p.role]}>{ROLE_LABEL[p.role]}</Badge>
                    {p.onLeaveToday && (
                      <Badge tone="warning">
                        <Palmtree className="size-3" aria-hidden /> On leave
                      </Badge>
                    )}
                    {p.status === 'invited' && (
                      <Badge tone="info">
                        <MailPlus className="size-3" aria-hidden /> Invited
                      </Badge>
                    )}
                    {p.status === 'off' && <Badge tone="danger">Turned off</Badge>}
                  </div>
                </div>
                {manager && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditing({ mode: 'edit', member: p })}
                    aria-label={`Manage ${p.name}`}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                )}
              </div>
              <div className="mt-5">
                <div className="mb-1.5 flex justify-between text-xs">
                  <Link
                    to={`/tickets?assignee=${p.id}`}
                    className="text-text-muted hover:text-accent hover:underline"
                  >
                    {p.openTickets} open tickets
                  </Link>
                  <span className="text-text-faint">
                    {p.status === 'invited'
                      ? `Added ${shortDate(p.createdAt.slice(0, 10))}`
                      : `Seen ${timeAgo(p.lastSeenAt)}`}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/8">
                  <div
                    className={cx(
                      'h-full rounded-full',
                      load >= 100
                        ? 'bg-danger'
                        : load >= 75
                          ? 'bg-warning'
                          : 'bg-gradient-to-r from-accent to-accent-2',
                    )}
                    style={{ width: `${String(load)}%` }}
                  />
                </div>
              </div>
              {p.skills.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {p.skills.map((s) => (
                    <span
                      key={s}
                      className="rounded-md bg-white/6 px-2 py-0.5 text-[11px] text-text-muted"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {editing && (
        <MemberDialog editing={editing} session={session} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function Suggestions({
  items,
  onAdd,
}: {
  items: MemberSuggestion[];
  onAdd: (s: MemberSuggestion) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <Card className="mb-5">
      <CardTitle icon={<Sparkles className="size-4 text-accent" />}>
        Found in CORE AI Studio and Core Pixel
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="ml-auto text-xs font-normal text-text-faint hover:text-text"
        >
          {open ? 'Hide' : `Show ${String(items.length)}`}
        </button>
      </CardTitle>
      {open && (
        <>
          <p className="mb-3 text-xs text-text-faint">
            These people use the other CORE apps but are not in the Hub yet.
          </p>
          <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {items.slice(0, 12).map((s) => (
              <li key={s.email} className="glass flex items-center gap-3 !rounded-xl p-2.5">
                <Avatar id={s.email} name={nameFromEmail(s.email) || s.email} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">{s.email}</div>
                  <div className="truncate text-[11px] text-text-faint">
                    {s.apps.map((a) => APP_NAMES[a]).join(' · ')} · active {shortDate(s.lastActive)}
                  </div>
                </div>
                <Button size="sm" onClick={() => onAdd(s)}>
                  Add
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function MemberDialog({
  editing,
  session,
  onClose,
}: {
  editing: Editing;
  session: Session;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const isAdmin = session.user.role === 'admin';
  const member = editing.mode === 'edit' ? editing.member : null;
  const self = member?.id === session.user.id;
  const prefill = editing.mode === 'add' ? editing.prefill : undefined;
  const [email, setEmail] = useState(prefill?.email ?? '');
  const [name, setName] = useState(member?.name ?? prefill?.name ?? '');
  const [title, setTitle] = useState(member?.title ?? '');
  const [skills, setSkills] = useState(member?.skills.join(', ') ?? '');
  const [role, setRole] = useState<Role>(member?.role ?? 'member');
  const [active, setActive] = useState(member?.active ?? true);

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ['people'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    if (self) void queryClient.invalidateQueries({ queryKey: keys.session });
    onClose();
  };
  const skillList = () =>
    skills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  const save = useMutation({
    mutationFn: () =>
      member
        ? api('PATCH', `/api/v1/people/${member.id}`, {
            name: name.trim(),
            title: title.trim() || null,
            skills: skillList(),
            ...(isAdmin && !self ? { role, active } : {}),
          })
        : api('POST', '/api/v1/people', {
            email: email.trim(),
            name: name.trim(),
            role,
            title: title.trim() || null,
            skills: skillList(),
          }),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: () => api('DELETE', `/api/v1/people/${member?.id ?? ''}`),
    onSuccess: done,
  });
  const error = save.error ?? remove.error;

  return (
    <Dialog open onClose={onClose} title={member ? `Manage ${member.name}` : 'Add a team member'}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {error && <Alert>{errorText(error)}</Alert>}
        {!member && (
          <p className="text-xs text-text-muted">
            They sign in with their usual CORE account (the same email and password as CORE AI
            Studio). Nothing is emailed; just tell them the Hub link.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Work email">
            {(id) => (
              <Input
                id={id}
                type="email"
                required
                disabled={Boolean(member)}
                value={member?.email ?? email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (!name) setName(nameFromEmail(e.target.value));
                }}
                placeholder="name@company.com"
              />
            )}
          </Field>
          <Field label="Name">
            {(id) => (
              <Input id={id} required value={name} onChange={(e) => setName(e.target.value)} />
            )}
          </Field>
        </div>
        <Field label="Job title">
          {(id) => (
            <Input
              id={id}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Senior UX designer"
            />
          )}
        </Field>
        <Field label="Skills" hint="Comma separated, e.g. Research, Prototyping, Figma">
          {(id, d) => (
            <Input
              id={id}
              aria-describedby={d}
              value={skills}
              onChange={(e) => setSkills(e.target.value)}
            />
          )}
        </Field>
        {!self && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Role"
              hint={isAdmin ? 'Heads see the team view and approve leave' : 'Only admins add heads'}
            >
              {(id, d) => (
                <Select
                  id={id}
                  aria-describedby={d}
                  value={role}
                  disabled={!isAdmin}
                  onChange={(e) => setRole(e.target.value as Role)}
                >
                  <option value="member">Member</option>
                  <option value="head">Design head</option>
                  <option value="admin">Admin</option>
                </Select>
              )}
            </Field>
            {member && (
              <Field label="Access" hint="Turning off signs them out at once">
                {(id, d) => (
                  <Select
                    id={id}
                    aria-describedby={d}
                    value={active ? 'on' : 'off'}
                    disabled={!isAdmin}
                    onChange={(e) => setActive(e.target.value === 'on')}
                  >
                    <option value="on">Can sign in</option>
                    <option value="off">Turned off</option>
                  </Select>
                )}
              </Field>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          {member && isAdmin && !self && member.status === 'invited' && (
            <Button
              variant="danger"
              className="mr-auto"
              loading={remove.isPending}
              onClick={() => {
                if (window.confirm(`Remove the invite for ${member.email}?`)) remove.mutate();
              }}
            >
              Remove invite
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={save.isPending}>
            {member ? 'Save' : 'Add member'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
