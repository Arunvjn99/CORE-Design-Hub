#!/usr/bin/env node
// End-to-end API test against a running local stack (AUTH_MODE=dev).  node scripts/integration.mjs [baseUrl]
const BASE = process.argv[2] ?? 'http://localhost:8095';
let failures = 0;
const ok = (cond, label) => {
  console.log(`${cond ? '✔' : '✘'} ${label}`);
  if (!cond) failures += 1;
};

function client() {
  let cookie = '';
  let csrf = '';
  const call = async (method, path, body, extra = {}) => {
    const isForm = body instanceof FormData;
    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(csrf && method !== 'GET' && !extra.noCsrf ? { 'x-csrf-token': csrf } : {}),
        ...(body && !isForm ? { 'content-type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, data, headers: res.headers };
  };
  return {
    call,
    async signIn(email, name) {
      const r = await call('POST', '/api/v1/auth/dev/session', { email, name });
      csrf = r.data?.csrfToken ?? '';
      return r;
    },
  };
}

const stamp = Date.now();
const admin = client();
const member = client();

const health = await admin.call('GET', '/api/health');
ok(health.status === 200 && health.data.ok, 'health check');
ok(
  (await admin.call('GET', '/api/v1/auth/session')).status === 401,
  'session is 401 before sign-in',
);
const cfg = await admin.call('GET', '/api/v1/auth/config');
ok(cfg.data.mode === 'dev', 'auth config says dev mode');

const a = await admin.signIn('admin@example.com', 'Ada Admin');
ok(a.status === 200 && a.data.user.role === 'admin', 'bootstrap admin signs in as admin');
const m = await member.signIn(`member${stamp}@example.com`, 'Maya Member');
ok(m.status === 200 && m.data.user.role === 'member', 'new member signs in as member');

ok(
  (await admin.call('POST', '/api/v1/tickets', { title: 'No csrf' }, { noCsrf: true })).status ===
    403,
  'write without CSRF token is refused',
);

const people = await admin.call('GET', '/api/v1/people');
const maya = people.data.find((p) => p.email === `member${stamp}@example.com`);
ok(Boolean(maya), 'people list includes the new member');

ok(
  (await member.call('PATCH', `/api/v1/people/${maya.id}`, { role: 'admin' })).status === 403,
  'member cannot change roles',
);
ok(
  (
    await admin.call('PATCH', `/api/v1/people/${maya.id}`, {
      title: 'UX designer',
      skills: ['Figma', 'Research'],
    })
  ).status === 204,
  'admin edits a member',
);

const created = await admin.call('POST', '/api/v1/tickets', {
  title: `Plan details screen ${stamp}`,
  assigneeId: maya.id,
  dueDate: '2026-01-05',
  priority: 2,
});
ok(
  created.status === 201 && created.data.delayedDays > 0,
  'admin creates an assigned, overdue ticket',
);
const id = created.data.id;

const moved = await member.call('PATCH', `/api/v1/tickets/${id}`, {
  hubState: 'in_progress',
  figmaUrl: 'https://www.figma.com/design/ABC?node-id=1-2',
});
ok(
  moved.status === 200 && moved.data.hubState === 'in_progress',
  'assignee moves own ticket to In progress',
);
ok(
  (await member.call('PATCH', `/api/v1/tickets/${id}`, { figmaUrl: 'https://evil.example.com' }))
    .status === 400,
  'non-Figma link is refused',
);

const other = await admin.call('POST', '/api/v1/tickets', {
  title: `Someone else's work ${stamp}`,
});
await admin.call('PATCH', `/api/v1/tickets/${other.data.id}`, { assigneeId: a.data.user.id });
ok(
  (await member.call('PATCH', `/api/v1/tickets/${other.data.id}`, { hubState: 'done' })).status ===
    403,
  "member cannot move someone else's ticket",
);

ok(
  (
    await member.call('POST', `/api/v1/tickets/${id}/notes`, {
      kind: 'follow_up',
      body: 'Check copy with BA',
      remindOn: '2026-12-01',
    })
  ).status === 201,
  'follow-up note added',
);

const form = new FormData();
form.append('file', new Blob(['hello hub'], { type: 'text/plain' }), 'notes.txt');
const up = await member.call('POST', `/api/v1/tickets/${id}/attachments`, form);
ok(up.status === 201, 'file attached');
const bad = new FormData();
bad.append('file', new Blob(['<script>'], { type: 'text/html' }), 'x.html');
ok(
  (await member.call('POST', `/api/v1/tickets/${id}/attachments`, bad)).status === 415,
  'HTML upload is refused',
);

const detail = await member.call('GET', `/api/v1/tickets/${id}`);
ok(
  detail.data.notes.some((n) => n.kind === 'state_change') && detail.data.attachments.length === 1,
  'ticket detail has history and the file',
);
const dl = await member.call('GET', `/api/v1/tickets/attachments/${up.data.id}`);
ok(
  dl.status === 200 &&
    dl.data === 'hello hub' &&
    /attachment/.test(dl.headers.get('content-disposition') ?? ''),
  'file downloads as an attachment',
);
ok(
  (await client().call('GET', `/api/v1/tickets/attachments/${up.data.id}`)).status === 401,
  'file is private to signed-in people',
);

const listAll = await member.call('GET', '/api/v1/tickets');
ok(listAll.status === 200 && listAll.data.some((t) => t.id === id), 'ticket list loads');
const listMine = await member.call('GET', '/api/v1/tickets?assignee=me&state=in_progress');
ok(
  listMine.status === 200 &&
    listMine.data.every((t) => t.hubState === 'in_progress' && t.assignee?.id === maya.id),
  'ticket list filters by assignee and status',
);
const listQ = await member.call('GET', `/api/v1/tickets?q=${encodeURIComponent('50%_x')}`);
ok(listQ.status === 200 && Array.isArray(listQ.data), 'ticket filter text with % and _ is safe');

const leave = await member.call('POST', '/api/v1/leave', {
  kind: 'annual',
  startDate: '2026-12-21',
  endDate: '2026-12-23',
});
ok(leave.status === 201, 'member requests leave');
ok(
  (await member.call('POST', `/api/v1/leave/${leave.data.id}/decision`, { decision: 'approved' }))
    .status === 403,
  'member cannot approve leave',
);
ok(
  (await admin.call('POST', `/api/v1/leave/${leave.data.id}/decision`, { decision: 'approved' }))
    .status === 204,
  'admin approves leave',
);
const cal = await admin.call('GET', '/api/v1/leave?from=2026-12-01&to=2026-12-31');
ok(
  cal.data.some((l) => l.id === leave.data.id && l.status === 'approved'),
  'calendar shows approved leave',
);

const team = await admin.call('GET', '/api/v1/dashboard/team');
ok(
  team.status === 200 && team.data.stats.delayed >= 1 && team.data.delays.some((t) => t.id === id),
  'head dashboard shows the delay',
);
ok(
  (await member.call('GET', '/api/v1/dashboard/team')).status === 403,
  'member cannot open the team dashboard',
);
const mine = await member.call('GET', '/api/v1/dashboard/me');
ok(mine.status === 200 && mine.data.tickets.some((t) => t.id === id), 'my work lists the ticket');

const search = await member.call(
  'GET',
  `/api/v1/search?q=${encodeURIComponent(`Plan details screen ${stamp}`)}`,
);
ok(search.data.tickets.length === 1, 'search finds the ticket');

ok(
  (
    await member.call('PUT', '/api/v1/integrations/apps', {
      aiStudioUrl: 'https://x.example.com',
      pixelUrl: null,
    })
  ).status === 403,
  'member cannot change settings',
);
const apps = await admin.call('PUT', '/api/v1/integrations/apps', {
  aiStudioUrl: 'https://studio.example.com',
  pixelUrl: null,
});
ok(
  apps.status === 200 && apps.data.apps.aiStudioUrl.startsWith('https://'),
  'admin saves app links',
);
const az = await admin.call('PUT', '/api/v1/integrations/azure', {
  orgUrl: 'https://dev.azure.com/example',
  project: 'Example',
  areaPaths: ['Example\\Design'],
  token: 'x'.repeat(52),
});
ok(
  az.status === 200 &&
    az.data.azure.configured &&
    az.data.azure.hasToken &&
    !JSON.stringify(az.data).includes('x'.repeat(52)),
  'Azure settings saved; token never returned',
);
const hookBad = await fetch(
  `${BASE}/api/v1/hooks/azure/${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}`,
  { method: 'POST', body: '{}', headers: { authorization: 'Basic aHViOm5vcGU=' } },
);
ok(hookBad.status === 401, 'webhook with a wrong password is refused');

ok(
  (await admin.call('GET', '/api/v1/people')).status === 200 &&
    (await admin.call('GET', '/api/v1/integrations')).status === 200,
  'people and settings pages load',
);
const audit = await admin.call('GET', '/api/v1/audit');
ok(
  audit.data.some((e) => e.action === 'settings.azure_saved') &&
    audit.data.some((e) => e.action === 'leave.approved'),
  'audit log records the changes',
);

// ── Comments and private notes ──
await member.call('POST', `/api/v1/tickets/${id}/notes`, {
  kind: 'comment',
  body: 'Shared comment',
});
await member.call('POST', `/api/v1/tickets/${id}/notes`, { kind: 'note', body: 'My secret note' });
const asMember = await member.call('GET', `/api/v1/tickets/${id}`);
const asAdmin = await admin.call('GET', `/api/v1/tickets/${id}`);
ok(
  asMember.data.notes.some((n) => n.body === 'My secret note' && n.private) &&
    asMember.data.notes.some((n) => n.body === 'Shared comment' && !n.private),
  'author sees their private note and the shared comment',
);
ok(
  !asAdmin.data.notes.some((n) => n.body === 'My secret note') &&
    asAdmin.data.notes.some((n) => n.body === 'Shared comment'),
  'even an admin cannot read someone else’s private note (row-level security)',
);
const comment = asMember.data.notes.find((n) => n.body === 'Shared comment');
ok(
  (await admin.call('PATCH', `/api/v1/tickets/${id}/notes/${comment.id}`, { body: 'hacked' }))
    .status === 403,
  'only the author can edit a comment',
);
ok(
  (await member.call('PATCH', `/api/v1/tickets/${id}/notes/${comment.id}`, { body: 'Edited' }))
    .status === 204 &&
    (await member.call('GET', `/api/v1/tickets/${id}`)).data.notes.some(
      (n) => n.body === 'Edited' && n.editedAt,
    ),
  'author edits their comment (marked edited)',
);
ok(
  (await admin.call('DELETE', `/api/v1/tickets/${id}/notes/${comment.id}`)).status === 204,
  'an admin can remove a shared comment',
);

// ── Work from home and leave advice ──
const wfh = await member.call('POST', '/api/v1/leave', {
  kind: 'wfh',
  startDate: '2027-02-01',
  endDate: '2027-02-01',
});
ok(wfh.status === 201, 'work-from-home request created');
const advice = await admin.call('GET', '/api/v1/leave/advice?from=2027-02-01&to=2027-02-05');
ok(
  advice.status === 200 &&
    ['good', 'caution', 'avoid'].includes(advice.data.verdict) &&
    advice.data.workingDays === 5 &&
    advice.data.days[0].wfh.some((u) => u.id === maya.id) &&
    !advice.data.days[0].away.some((u) => u.id === maya.id),
  'leave advice: WFH counts as available, verdict given',
);
ok(
  (await admin.call('GET', '/api/v1/leave/advice?from=2027-02-05&to=2027-02-01')).status === 400,
  'leave advice rejects reversed dates',
);

// ── Members ──
const newEmail = `new${stamp}@example.com`;
ok(
  (await member.call('POST', '/api/v1/people', { email: newEmail, name: 'X' })).status === 403,
  'a member cannot add people',
);
const added = await admin.call('POST', '/api/v1/people', {
  email: newEmail.toUpperCase(),
  name: 'Nia New',
  title: 'UX designer',
  skills: ['Research'],
});
ok(added.status === 201, 'admin adds a member');
ok(
  (await admin.call('POST', '/api/v1/people', { email: newEmail, name: 'Again' })).status === 409,
  'adding the same email twice is refused',
);
const nia = (await admin.call('GET', '/api/v1/people')).data.find((p) => p.email === newEmail);
ok(nia?.status === 'invited' && nia.title === 'UX designer', 'new member shows as invited');
ok(
  (await admin.call('PATCH', `/api/v1/people/${nia.id}`, { name: 'Nia N', role: 'head' }))
    .status === 204,
  'admin edits name and role',
);
ok(
  (await admin.call('DELETE', `/api/v1/people/${maya.id}`)).status === 409,
  'people with history cannot be removed (turn off instead)',
);
ok(
  (await admin.call('DELETE', `/api/v1/people/${nia.id}`)).status === 204,
  'unused invite removed',
);
const invited = client();
const inv = await admin.call('POST', '/api/v1/people', {
  email: `inv${stamp}@example.com`,
  name: 'Ivy',
});
const ivy = await invited.signIn(`inv${stamp}@example.com`, 'Ivy Signed');
ok(
  inv.status === 201 && ivy.status === 200 && ivy.data.user.name === 'Ivy',
  'an added member signs in and keeps the name the admin gave',
);
ok(
  (await admin.call('GET', '/api/v1/people/suggestions')).status === 200,
  'member suggestions load',
);

// ── Groq (admin only) and AI ──
ok(
  (await member.call('POST', '/api/v1/ai/ask', { question: 'Who is free?' })).data?.error?.code ===
    'AI_OFF',
  'AI says it is not set up until an admin adds a Groq key',
);
ok(
  (await member.call('PUT', '/api/v1/integrations/groq', { apiKey: 'g'.repeat(40) })).status ===
    403,
  'a member cannot set the Groq key',
);
const badKey = await admin.call('PUT', '/api/v1/integrations/groq', {
  apiKey: 'gsk_' + 'k'.repeat(40),
});
ok(
  badKey.status === 400 && !JSON.stringify(badKey.data).includes('k'.repeat(40)),
  'a key Groq refuses is not saved (checked with Groq first)',
);
ok(
  (await admin.call('PUT', '/api/v1/integrations/groq', { apiKey: 'not-a-groq-key-at-all-123' }))
    .status === 400,
  'a key that is not a Groq key is rejected',
);
ok(
  (await admin.call('GET', '/api/v1/integrations')).data.groq.configured === false,
  'no Groq key is saved after the rejected attempts',
);
ok(
  (await admin.call('PUT', '/api/v1/integrations/groq', { apiKey: null })).data.groq.configured ===
    false,
  'admin removes the Groq key',
);

// ── Remove saved tokens ──
ok(
  (await member.call('DELETE', '/api/v1/integrations/figma/token')).status === 403,
  'a member cannot remove tokens',
);
const noAz = await admin.call('DELETE', '/api/v1/integrations/azure/token');
ok(noAz.status === 200 && noAz.data.azure.hasToken === false, 'admin removes the Azure token');
ok(
  (await admin.call('DELETE', '/api/v1/integrations/github/token')).status === 404,
  'unknown token kinds are not found',
);

// ── Analytics ──
const an = await member.call('GET', '/api/v1/analytics?days=30');
ok(an.status === 200 && an.data.daily.length === 30 && an.data.totals, 'analytics page loads');
ok(
  (await member.call('GET', '/api/v1/analytics?days=5')).status === 400,
  'analytics rejects odd periods',
);
ok(
  (await member.call('POST', '/api/v1/analytics/sync')).status === 403,
  'only admins sync analytics',
);

// ── Design pulse ──
const pulse = await member.call('GET', '/api/v1/pulse');
ok(
  pulse.status === 200 && pulse.data.fact.text && pulse.data.challenge.title,
  'design pulse loads with a daily fact and challenge',
);
ok(
  pulse.data.items.concat(pulse.data.highlights).every((i) => /^https?:\/\//.test(i.url)),
  'pulse articles only link to http(s) pages',
);
const joined = await member.call('POST', '/api/v1/pulse/challenge');
ok(
  joined.status === 200 && joined.data.joined && joined.data.people.length >= 1,
  'join the team challenge',
);
const seen = await admin.call('GET', '/api/v1/pulse');
ok(
  seen.data.challenge.people.length >= 1 && !seen.data.challenge.joined,
  'teammates see who joined',
);
const left = await member.call('DELETE', '/api/v1/pulse/challenge');
ok(left.status === 200 && !left.data.joined, 'leave the team challenge');
ok(
  (await member.call('GET', '/api/v1/pulse/img/not-an-id')).status === 404,
  'the image relay refuses unknown ids',
);

ok((await member.call('POST', '/api/v1/auth/logout')).status === 204, 'sign out');
ok(
  (await member.call('GET', '/api/v1/auth/session')).status === 401,
  'session ends after sign-out',
);

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
