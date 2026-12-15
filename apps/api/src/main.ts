import { serve } from '@hono/node-server';
import pino from 'pino';
import { createApp } from './app';
import { loadConfig } from './config';
import { todayUtc } from './context';
import { createDb } from './db/client';
import { diskStorage } from './lib/storage';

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

const shutdown = () => {
  log.info('shutting down');
  server.close(() => void pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
