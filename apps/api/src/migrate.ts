import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

/**
 * Runs migrations as the database owner (MIGRATION_DATABASE_URL), then gives the app role its
 * login password (HUB_APP_DB_PASSWORD) so the API never connects as the owner.
 */
const url = process.env['MIGRATION_DATABASE_URL'] ?? process.env['DATABASE_URL'];
if (!url) throw new Error('MIGRATION_DATABASE_URL is required');

const here = dirname(fileURLToPath(import.meta.url));
const folder = [
  join(here, '../drizzle'),
  join(here, 'drizzle'),
  join(process.cwd(), 'drizzle'),
].find((p) => existsSync(p));
if (!folder) throw new Error('drizzle migrations folder not found');

const pool = new pg.Pool({ connectionString: url, max: 1 });
try {
  await migrate(drizzle(pool), { migrationsFolder: folder });
  const password = process.env['HUB_APP_DB_PASSWORD'];
  if (password) {
    const client = await pool.connect();
    try {
      const quoted = (
        await client.query<{ q: string }>('select quote_literal($1) as q', [password])
      ).rows[0]?.q;
      await client.query(`ALTER ROLE hub_app WITH LOGIN PASSWORD ${quoted}`);
    } finally {
      client.release();
    }
  }
  console.log('migrations applied');
} finally {
  await pool.end();
}
