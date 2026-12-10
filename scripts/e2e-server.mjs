import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.env.E2E_PORT ?? 3000);
const pgDir = process.env.E2E_PG_DIR ?? '/tmp/opencode/murmur-e2e-pg';
const pgPort = Number(process.env.E2E_PG_PORT ?? 55_436);
const redisPort = Number(process.env.E2E_REDIS_PORT ?? 56_383);
const databaseUrl = `postgres://murmur:murmur@127.0.0.1:${pgPort}/murmur`;
const redisUrl = `redis://127.0.0.1:${redisPort}`;
const origin = process.env.E2E_ORIGIN ?? 'http://127.0.0.1:5173';

await rm(pgDir, { recursive: true, force: true });
await mkdir(pgDir, { recursive: true });
await mkdir('/tmp/opencode/murmur-e2e-redis', { recursive: true });

const postgres = new EmbeddedPostgres({
  databaseDir: pgDir,
  user: 'murmur',
  password: 'murmur',
  port: pgPort,
  persistent: false,
});

function waitForExit(child, label) {
  return new Promise((resolve, reject) => {
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${label} exited with code ${code}`));
    });
    child.on('error', reject);
  });
}

async function startRedis() {
  const child = spawn(path.join(root, '.dev/redis-server'), [
    '--port', String(redisPort),
    '--bind', '127.0.0.1',
    '--save', '',
    '--appendonly', 'no',
    '--dir', '/tmp/opencode/murmur-e2e-redis',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`redis did not start: ${output}`)), 15_000);
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      if (output.includes('Ready to accept connections')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on('exit', (code) => reject(new Error(`redis exited with ${code}: ${output}`)));
  });
  return child;
}

await postgres.initialise();
await postgres.start();
await postgres.createDatabase('murmur');
const redis = await startRedis();

const env = {
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: databaseUrl,
  REDIS_URL: redisUrl,
  PUBLIC_ORIGIN: origin,
  INSTANCE_ID: 'e2e',
  LOG_LEVEL: 'warn',
  SERVE_WEB: 'false',
};

const seed = spawn(process.execPath, [path.join(root, 'apps/server/src/db/seed.js')], {
  env,
  stdio: 'inherit',
  cwd: root,
});
await waitForExit(seed, 'seed');

const [{ buildApp }, { loadConfig }] = await Promise.all([
  import('../apps/server/src/app.js'),
  import('../apps/server/src/config.js'),
]);

const config = loadConfig(env);
const app = await buildApp({ config });
await app.listen({ host: '127.0.0.1', port });
await app.gateway.start();
console.info(`test server ready on http://127.0.0.1:${port}`);

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  console.info('shutdown: starting');
  const failsafe = setTimeout(() => {
    if (redis.exitCode === null) redis.kill('SIGKILL');
    process.exit(1);
  }, 15_000);
  failsafe.unref();
  console.info('shutdown: closing app');
  await Promise.race([
    app.close().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  console.info('shutdown: app closed');
  if (redis.exitCode === null) redis.kill('SIGTERM');
  await new Promise((resolve) => {
    if (redis.exitCode !== null) return resolve(undefined);
    const timer = setTimeout(() => {
      if (redis.exitCode === null) redis.kill('SIGKILL');
      resolve(undefined);
    }, 3_000);
    redis.once('exit', () => {
      clearTimeout(timer);
      resolve(undefined);
    });
  });
  if (redis.exitCode === null) {
    try {
      process.kill(redis.pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  }
  console.info('shutdown: redis stopped');
  await Promise.race([
    postgres.stop().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ]);
  console.info('shutdown: postgres stopped');
  clearTimeout(failsafe);
  process.exit(0);
}

console.info('shutdown handlers registered');
process.on('SIGTERM', () => {
  console.info('received SIGTERM');
  void shutdown();
});
process.on('SIGINT', () => {
  console.info('received SIGINT');
  void shutdown();
});
