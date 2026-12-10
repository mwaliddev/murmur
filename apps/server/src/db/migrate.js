import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';
import { createPool } from './pool.js';

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

/**
 * Apply all pending migrations, in filename order.
 * @param {import('./pool.js').Database} db
 * @param {{ logger?: Pick<Console, 'info' | 'error'> }} [options]
 */
export async function migrateUp(db, options = {}) {
  const logger = options.logger ?? console;
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const files = (await readdir(migrationsDir))
    .filter((file) => file.endsWith('.sql') && !file.endsWith('.down.sql'))
    .sort();
  const applied = new Set(
    (await db.query('SELECT version FROM schema_migrations')).rows.map((row) => row.version),
  );
  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    if (applied.has(version)) continue;
    const sql = await readFile(path.join(migrationsDir, file), 'utf8');
    await db.transaction(async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [version]);
    });
    logger.info(`applied migration ${version}`);
  }
  return files.map((file) => file.replace(/\.sql$/, ''));
}

/**
 * Roll back the most recently applied migration. Intended for development and
 * documented release recovery, not automatic production use.
 * @param {import('./pool.js').Database} db
 * @param {{ logger?: Pick<Console, 'info' | 'error'> }} [options]
 */
export async function migrateDown(db, options = {}) {
  const logger = options.logger ?? console;
  const result = await db.query(
    'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1',
  );
  const version = result.rows[0]?.version;
  if (!version) {
    logger.info('no migrations to roll back');
    return null;
  }
  const file = path.join(migrationsDir, `${version}.down.sql`);
  const sql = await readFile(file, 'utf8');
  await db.transaction(async (client) => {
    await client.query(sql);
    await client.query('DELETE FROM schema_migrations WHERE version = $1', [version]);
  });
  logger.info(`rolled back migration ${version}`);
  return version;
}

async function main() {
  const config = loadConfig();
  const db = createPool({ connectionString: config.DATABASE_URL, max: 2 });
  try {
    const direction = process.argv[2] ?? 'up';
    if (direction === 'down') await migrateDown(db);
    else await migrateUp(db);
  } finally {
    await db.close();
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
