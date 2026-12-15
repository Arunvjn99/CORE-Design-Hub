import { serve } from '@hono/node-server';
import pino from 'pino';
import { createApp } from './app';
import { loadConfig } from './config';
import { todayUtc } from './context';
import { createDb } from './db/client';
import { orgs } from './db/schema';
import { diskStorage } from './lib/storage';
import { sourceUrls, syncAnalytics } from './services/analytics';
import { syncAzure } from './services/sync';

const config = loadConfig();
const log = pino({
  level: config.LOG_LEVEL,
  redact: ['req.headers.authorization', 'req.headers.cookie', '*.token', '*.accessToken'],
  base: { service: 'hub-api' },
});
const { db, pool } = createDb(config.DATABASE_URL);
const storage = diskStorage(config.STORAGE_DIR);
await storage.ready();

const app = createApp({ config, db, log, storage, fetchFn: fetch, today: todayUtc });
const server = serve({ fetch: app.fetch, port: config.PORT, hostname: '0.0.0.0' }, (info) => {
  log.info({ port: info.port, authMode: config.AUTH_MODE }, 'CORE Design Hub API listening');
});

/** Background syncs: Azure tickets and app analytics, every SYNC_EVERY_MINUTES. */
async function backgroundSync() {
  const deps = { config, db, log, storage, fetchFn: fetch, today: todayUtc };
  const orgRows = await db.select({ id: orgs.id }).from(orgs);
  for (const { id } of orgRows) {
    if (Object.keys(sourceUrls(deps)).length)
      await syncAnalytics(deps, id).catch((e: Error) =>
        log.warn({ err: e.message }, 'analytics sync'),
      );
    await syncAzure(deps, id, null).catch((e: Error) =>
      log.debug({ err: e.message }, 'azure sync skipped'),
    );
  }
}
let timer: NodeJS.Timeout | undefined;
if (config.SYNC_EVERY_MINUTES > 0) {
  // First run after 90 s: the release script joins the app networks right after start.
  setTimeout(() => void backgroundSync(), 90_000).unref();
  timer = setInterval(() => void backgroundSync(), config.SYNC_EVERY_MINUTES * 60_000);
  timer.unref();
}

const shutdown = () => {
  if (timer) clearInterval(timer);
  log.info('shutting down');
  server.close(() => void pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
