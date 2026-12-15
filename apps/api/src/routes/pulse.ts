import type { Pulse } from '@hub/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { type AppDeps, type AppEnv, type AuthInfo, audit, requireAuth, tx } from '../context';
import { challengeEntries, users } from '../db/schema';
import { dailyChallenge, dailyFact } from '../services/pulse-daily';
import { getPulse, mixItems, pickHighlights, relayImage } from '../services/pulse';

/** Design pulse: live design/AI reading, a daily fact and a team challenge people can join. */
export function pulseRoutes(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  const challengeView = async (auth: AuthInfo, day: string) =>
    tx(deps, auth, async (t) => {
      const people = await t
        .select({ id: users.id, name: users.name })
        .from(challengeEntries)
        .innerJoin(users, eq(users.id, challengeEntries.userId))
        .where(eq(challengeEntries.day, day))
        .orderBy(asc(challengeEntries.createdAt));
      return { people, joined: people.some((p) => p.id === auth.userId) };
    });

  app.get('/', async (c) => {
    const auth = requireAuth(c);
    const today = deps.today();
    const [feed, entries] = await Promise.all([getPulse(deps.fetchFn), challengeView(auth, today)]);
    const highlights = pickHighlights(feed.items);
    const rest = mixItems(feed.items.filter((i) => !highlights.includes(i))).slice(0, 24);
    const ch = dailyChallenge(today);
    return c.json({
      highlights,
      items: rest,
      fact: dailyFact(today),
      challenge: { day: today, ...ch, ...entries },
      updatedAt: feed.updatedAt,
      failedSources: feed.failed,
    } satisfies Pulse);
  });

  /** Join (or leave) today's team challenge. */
  app.post('/challenge', async (c) => {
    const auth = requireAuth(c);
    const today = deps.today();
    await tx(deps, auth, async (t) => {
      await t
        .insert(challengeEntries)
        .values({ orgId: auth.orgId, day: today, userId: auth.userId })
        .onConflictDoNothing();
      await audit(t, auth, 'pulse.challenge_joined', null, { day: today });
    });
    return c.json({ day: today, ...(await challengeView(auth, today)) });
  });
  app.delete('/challenge', async (c) => {
    const auth = requireAuth(c);
    const today = deps.today();
    await tx(deps, auth, async (t) => {
      await t
        .delete(challengeEntries)
        .where(and(eq(challengeEntries.day, today), eq(challengeEntries.userId, auth.userId)));
      await audit(t, auth, 'pulse.challenge_left', null, { day: today });
    });
    return c.json({ day: today, ...(await challengeView(auth, today)) });
  });

  /** Thumbnails, relayed so the browser never loads third-party images (privacy + strict CSP). */
  app.get('/img/:id', async (c) => {
    requireAuth(c);
    const id = c.req.param('id');
    if (!/^[0-9a-f]{16}$/.test(id)) return c.body(null, 404);
    const img = await relayImage(id, deps.fetchFn);
    if (!img) return c.body(null, 404);
    return c.body(new Uint8Array(img.body), 200, {
      'content-type': img.type,
      'cache-control': 'private, max-age=86400',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'",
    });
  });

  return app;
}
