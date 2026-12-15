import { canManageTeam, type Member, type Role, type Session } from '@hub/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Palmtree, Pencil, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  Alert,
  Avatar,
  Badge,
  Button,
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
import { timeAgo } from '../lib/format';
import { keys, usePeople } from '../lib/queries';

const ROLE_TONE: Record<Role, 'accent' | 'info' | 'neutral'> = {
  admin: 'accent',
  head: 'info',
  member: 'neutral',
};

export function TeamPage({ session }: { session: Session }) {
  const people = usePeople();
  const [editing, setEditing] = useState<Member | null>(null);
  const manager = canManageTeam(session.user.role);
  const list = people.data ?? [];
  const active = list.filter((p) => p.active);
  const away = active.filter((p) => p.onLeaveToday).length;

  return (
    <div className="fade-in">
      <PageHeader
        title="Team"
        subtitle={
          people.data
            ? `${String(active.length)} people · ${String(active.length - away)} available today`
            : 'The design team'
        }
      />
      {people.isPending && <Spinner />}
      {people.isError && <Alert>{errorText(people.error)}</Alert>}
      {people.data && list.length === 0 && (
        <div className="glass">
          <Empty icon={<Users className="size-5" />} title="No one here yet">
            Teammates appear after they sign in once.
          </Empty>
        </div>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((p) => {
          const load = Math.min(100, Math.round((p.openTickets / 4) * 100));
          return (
            <li
              key={p.id}
              className={cx('glass relative overflow-hidden p-5', !p.active && 'opacity-55')}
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
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge tone={ROLE_TONE[p.role]} className="capitalize">
                      {p.role}
                    </Badge>
                    {p.onLeaveToday && (
                      <Badge tone="warning">
                        <Palmtree className="size-3" aria-hidden /> On leave
                      </Badge>
                    )}
                    {!p.active && <Badge tone="danger">Turned off</Badge>}
                  </div>
                </div>
                {manager && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditing(p)}
                    aria-label={`Edit ${p.name}`}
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
                  <span className="text-text-faint">Seen {timeAgo(p.lastSeenAt)}</span>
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
        <EditMember member={editing} session={session} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function EditMember({
  member,
  session,
  onClose,
}: {
  member: Member;
  session: Session;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const isAdmin = session.user.role === 'admin';
  const self = member.id === session.user.id;
  const [title, setTitle] = useState(member.title ?? '');
  const [skills, setSkills] = useState(member.skills.join(', '));
  const [role, setRole] = useState<Role>(member.role);
  const [active, setActive] = useState(member.active);
  const save = useMutation({
    mutationFn: () =>
      api('PATCH', `/api/v1/people/${member.id}`, {
        title: title.trim() || null,
        skills: skills
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        ...(isAdmin && !self ? { role, active } : {}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.people });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      if (self) void queryClient.invalidateQueries({ queryKey: keys.session });
      onClose();
    },
  });
  return (
    <Dialog open onClose={onClose} title={`Edit ${member.name}`}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {save.error && <Alert>{errorText(save.error)}</Alert>}
        <Field label="Title">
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
        {isAdmin && !self && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Role" hint="Heads see the team view and approve leave">
              {(id, d) => (
                <Select
                  id={id}
                  aria-describedby={d}
                  value={role}
                  onChange={(e) => setRole(e.target.value as Role)}
                >
                  <option value="member">Member</option>
                  <option value="head">Design head</option>
                  <option value="admin">Admin</option>
                </Select>
              )}
            </Field>
            <Field label="Access">
              {(id) => (
                <Select
                  id={id}
                  value={active ? 'on' : 'off'}
                  onChange={(e) => setActive(e.target.value === 'on')}
                >
                  <option value="on">Can sign in</option>
                  <option value="off">Turned off</option>
                </Select>
              )}
            </Field>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={save.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
