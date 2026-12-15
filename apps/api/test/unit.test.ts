import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config';
import {
  buildWiql,
  fetchWorkItemIds,
  fetchWorkItems,
  hubStateFromAzure,
  mapWorkItem,
  testAzure,
  workItemIdFromHook,
} from '../src/integrations/azure';
import { indexFigmaTeams, nodesFromDocument } from '../src/integrations/figma';
import { decryptSecret, encryptSecret } from '../src/lib/crypto';
import { averageCycleDays } from '../src/lib/mappers';
import { diskStorage } from '../src/lib/storage';
import { isAllowedEmail, SupabaseAuthError, verifySupabaseToken } from '../src/lib/supabase';

const KEY = randomBytes(32).toString('base64');
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const baseEnv = {
  DATABASE_URL: 'postgres://x',
  APP_ORIGIN: 'https://hub.example.com',
  HUB_ENCRYPTION_KEY: KEY,
  SUPABASE_URL: 'https://abc.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'pk',
};

describe('config', () => {
  it('refuses dev sign-in in production', () => {
    expect(() => loadConfig({ ...baseEnv, NODE_ENV: 'production', AUTH_MODE: 'dev' })).toThrow(
      /not allowed in production/,
    );
  });
  it('requires a 32-byte encryption key', () => {
    expect(() =>
      loadConfig({ ...baseEnv, HUB_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64').repeat(3) }),
    ).toThrow(/32 bytes/);
  });
  it('parses comma lists in lower case', () => {
    expect(
      loadConfig({ ...baseEnv, AUTH_ALLOWED_EMAIL_DOMAINS: 'Acme.com, example.org' })
        .AUTH_ALLOWED_EMAIL_DOMAINS,
    ).toEqual(['acme.com', 'example.org']);
  });
});

describe('secrets', () => {
  it('round-trips and detects tampering', () => {
    const enc = encryptSecret('token-123', KEY);
    expect(enc).not.toContain('token-123');
    expect(decryptSecret(enc, KEY)).toBe('token-123');
    const parts = enc.split('.');
    parts[3] = Buffer.from('other').toString('base64url');
    expect(() => decryptSecret(parts.join('.'), KEY)).toThrow();
  });
});

describe('azure', () => {
  it('builds a WIQL query with escaped area paths', () => {
    const q = buildWiql("Retire'Plan", ['RetirePlan\\Design', 'RetirePlan\\UX']);
    expect(q).toContain("[System.TeamProject] = 'Retire''Plan'");
    expect(q).toContain(
      "[System.AreaPath] UNDER 'RetirePlan\\Design' OR [System.AreaPath] UNDER 'RetirePlan\\UX'",
    );
  });

  it('maps Azure states to Hub states', () => {
    expect(hubStateFromAzure('Closed')).toBe('done');
    expect(hubStateFromAzure('Resolved')).toBe('review');
    expect(hubStateFromAzure('Active')).toBe('in_progress');
    expect(hubStateFromAzure('New')).toBe('new');
    expect(hubStateFromAzure(null)).toBe('new');
  });

  it('maps a work item and skips broken ones', () => {
    const item = mapWorkItem(
      {
        id: 42,
        fields: {
          'System.Title': 'Plan details screen',
          'System.State': 'Active',
          'System.WorkItemType': 'User Story',
          'System.AssignedTo': { displayName: 'Asha R', uniqueName: 'Asha@Acme.com' },
          'System.AreaPath': 'Retire\\Design',
          'Microsoft.VSTS.Scheduling.DueDate': '2026-12-20T00:00:00Z',
          'Microsoft.VSTS.Common.Priority': 2,
        },
      },
      'https://dev.azure.com/acme/',
      'Retire',
    );
    expect(item).toMatchObject({
      adoId: 42,
      assigneeEmail: 'asha@acme.com',
      dueDate: '2026-12-20',
      priority: 2,
      url: 'https://dev.azure.com/acme/Retire/_workitems/edit/42',
    });
    expect(mapWorkItem({ id: 1, fields: {} }, 'https://dev.azure.com/a', 'P')).toBeNull();
  });

  it('reads ids from service hook payloads', () => {
    expect(workItemIdFromHook({ resource: { workItemId: 7 } })).toBe(7);
    expect(workItemIdFromHook({ resource: { id: 9 } })).toBe(9);
    expect(workItemIdFromHook({})).toBeNull();
  });

  it('queries ids, then fetches work items in batches with basic auth', async () => {
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>)['authorization']).toBe(
        `Basic ${Buffer.from(':pat-000000000000000000000').toString('base64')}`,
      );
      if (url.includes('/wiql')) return json({ workItems: [{ id: 1 }, { id: 2 }] });
      return json({
        value: [
          { id: 1, fields: { 'System.Title': 'A' } },
          { id: 2, fields: { 'System.Title': 'B' } },
        ],
      });
    });
    const cfg = {
      orgUrl: 'https://dev.azure.com/acme',
      project: 'P',
      areaPaths: ['P\\D'],
      token: 'pat-000000000000000000000',
    };
    const ids = await fetchWorkItemIds(cfg, fetchFn);
    expect(ids).toEqual([1, 2]);
    expect((await fetchWorkItems(cfg, ids, fetchFn)).map((i) => i.title)).toEqual(['A', 'B']);
  });

  it('explains a refused token', async () => {
    await expect(
      testAzure({ orgUrl: 'https://dev.azure.com/a', project: 'P', token: 'x' }, async () =>
        json({}, 401),
      ),
    ).rejects.toThrow(/token was refused/);
  });
});

describe('figma', () => {
  it('indexes pages and top-level frames only', () => {
    const items = nodesFromDocument('K', 'Census', {
      children: [
        {
          id: '0:1',
          name: 'Screens',
          type: 'CANVAS',
          children: [
            { id: '1:2', name: 'Plan details', type: 'FRAME' },
            { id: '1:3', name: 'note', type: 'TEXT' },
          ],
        },
      ],
    });
    expect(items.map((i) => [i.kind, i.name, i.path])).toEqual([
      ['page', 'Screens', 'Census › Screens'],
      ['frame', 'Plan details', 'Census › Screens › Plan details'],
    ]);
  });

  it('walks teams → projects → files and keeps files it cannot open', async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes('/teams/'))
        return json({ name: 'Design', projects: [{ id: 5, name: 'CORE' }] });
      if (url.includes('/projects/'))
        return json({ files: [{ key: 'F1', name: 'Census', thumbnail_url: 't' }] });
      return json({}, 403);
    });
    const items = await indexFigmaTeams('tok', ['123456'], fetchFn);
    expect(items).toEqual([
      expect.objectContaining({ kind: 'file', fileKey: 'F1', path: 'Design › CORE › Census' }),
    ]);
  });
});

describe('sign-in', () => {
  const config = loadConfig({
    ...baseEnv,
    AUTH_ALLOWED_EMAIL_DOMAINS: 'acme.com',
    AUTH_ALLOWED_EMAILS: 'guest@gmail.com',
  });
  it('allows listed emails and domains only', () => {
    expect(isAllowedEmail(config, 'A@Acme.com')).toBe(true);
    expect(isAllowedEmail(config, 'guest@gmail.com')).toBe(true);
    expect(isAllowedEmail(config, 'x@acme.com.evil.io')).toBe(false);
  });
  it('verifies the token with Supabase and applies the allow-list', async () => {
    const user = {
      id: '9d6f1d63-6ed5-4a63-9f43-5f3f2f9b0c11',
      aud: 'authenticated',
      email: 'Asha@acme.com',
      email_confirmed_at: 'x',
      user_metadata: { full_name: 'Asha R' },
    };
    await expect(
      verifySupabaseToken(config, 't'.repeat(30), async () => json(user)),
    ).resolves.toMatchObject({ email: 'asha@acme.com', name: 'Asha R' });
    await expect(
      verifySupabaseToken(config, 't'.repeat(30), async () =>
        json({ ...user, email: 'x@other.com' }),
      ),
    ).rejects.toBeInstanceOf(SupabaseAuthError);
    await expect(
      verifySupabaseToken(config, 't'.repeat(30), async () => json({}, 401)),
    ).rejects.toMatchObject({ reason: 'invalid_token' });
  });
});

describe('storage', () => {
  it('stores by safe keys only', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'hub-'));
    const store = diskStorage(dir);
    const key = '9d6f1d63-6ed5-4a63-9f43-5f3f2f9b0c11/1d6f1d63-6ed5-4a63-9f43-5f3f2f9b0c12';
    await store.put(key, new TextEncoder().encode('hi'));
    const text = await new Response(await store.get(key)).text();
    expect(text).toBe('hi');
    await expect(store.put('../../etc/passwd', new Uint8Array())).rejects.toThrow(
      /Invalid storage key/,
    );
  });
});

describe('metrics', () => {
  it('averages cycle days from start (or creation) to done', () => {
    expect(
      averageCycleDays([
        {
          createdAt: '2026-12-01T00:00:00Z',
          startedAt: '2026-12-02T00:00:00Z',
          doneAt: '2026-12-04T00:00:00Z',
        },
        { createdAt: '2026-12-01T00:00:00Z', startedAt: null, doneAt: '2026-12-05T00:00:00Z' },
      ]),
    ).toBe(3);
    expect(averageCycleDays([])).toBeNull();
  });
});

describe('config empties', () => {
  it('treats empty values as not set', () => {
    expect(
      loadConfig({ ...baseEnv, AUTH_MODE: 'dev', SUPABASE_URL: '', SUPABASE_PUBLISHABLE_KEY: '' })
        .SUPABASE_URL,
    ).toBeUndefined();
  });
});
