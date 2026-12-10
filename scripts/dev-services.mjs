import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const pgDir = process.env.DEV_PG_DIR ?? '/tmp/opencode/murmur-dev-pg';
const pgPort = Number(process.env.DEV_PG_PORT ?? 5432);
const redisPort = Number(process.env.DEV_REDIS_PORT ?? 6379);
const redisDir = '/tmp/opencode/murmur-dev-redis';

await rm(pgDir, { recursive: true, force: true });
await mkdir(pgDir, { recursive: true });
await mkdir(redisDir, { recursive: true });

const postgres = new EmbeddedPostgres({
  databaseDir: pgDir,
  user: 'murmur',
  password: 'murmur',
  port: pgPort,
  persistent: false,
});

function startRedis() {
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(root, '.dev/redis-server'), [
      '--port', String(redisPort),
      '--bind', '127.0.0.1',
      '--save', '',
      '--appendonly', 'no',
      '--dir', redisDir,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    let output = '';
    const timer = setTimeout(() => reject(new Error(`Redis did not start: ${output}`)), 15_000);
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      if (output.includes('Ready to accept connections')) {
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.stderr.on('data', (chunk) => { output += chunk.toString(); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Redis exited with code ${code}: ${output}`));
    });
  });
}

function runNode(file, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file], {
      cwd: root,
      env,
      stdio: 'inherit',
    });
    child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`${file} exited with code ${code}`)));
    child.on('error', reject);
  });
}

await postgres.initialise();
await postgres.start();
await postgres.createDatabase('murmur');
const redis = await startRedis();

const env = {
  ...process.env,
  DATABASE_URL: `postgres://murmur:murmur@127.0.0.1:${pgPort}/murmur`,
  REDIS_URL: `redis://127.0.0.1:${redisPort}`,
};

await runNode(path.join(root, 'apps/server/src/db/migrate.js'), env);
await runNode(path.join(root, 'apps/server/src/db/seed.js'), env);

console.info(`Development services ready: PostgreSQL ${pgPort}, Redis ${redisPort}`);

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.info(`Stopping development services (${signal})`);
  if (redis.exitCode === null) redis.kill('SIGTERM');
  await Promise.race([
    postgres.stop().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ]);
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
