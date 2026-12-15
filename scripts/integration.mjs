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

ok((await member.call('POST', '/api/v1/auth/logout')).status === 204, 'sign out');
ok(
  (await member.call('GET', '/api/v1/auth/session')).status === 401,
  'session ends after sign-out',
);

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
