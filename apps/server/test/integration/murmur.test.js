import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createPool } from '../../src/db/pool.js';
import { migrateUp } from '../../src/db/migrate.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const redisBinary = path.resolve(here, '../../../../.dev/redis-server');
const pgDir = '/tmp/opencode/murmur-pg-integration';
const PG_PORT = 55_433;
const REDIS_PORT = 56_381;
const PG_URL = `postgres://murmur:murmur@127.0.0.1:${PG_PORT}/murmur`;
const REDIS_URL = `redis://127.0.0.1:${REDIS_PORT}`;
const ORIGIN = 'http://localhost:5173';

let postgres;
let redisProcess;
let appA;
let appB;
let portA;
let portB;

async function waitForRedis(process) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`redis did not start: ${output}`)), 15_000);
    process.stdout.on('data', (chunk) => {
      output += chunk.toString();
      if (output.includes('Ready to accept connections')) {
        clearTimeout(timer);
        resolve();
      }
    });
    process.on('exit', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`redis exited with ${code}: ${output}`));
    });
  });
}

async function makeApp(instanceId) {
  const config = loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: PG_URL,
    REDIS_URL,
    PUBLIC_ORIGIN: ORIGIN,
    INSTANCE_ID: instanceId,
    LOG_LEVEL: 'silent',
    COOKIE_SECURE: 'false',
  });
  const app = await buildApp({ config });
  await app.listen({ host: '127.0.0.1', port: 0 });
  await app.gateway.start();
  return app;
}

function cookieHeader(response) {
  const cookies = response.cookies ?? [];
  return cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
}

async function call(app, options, session) {
  const headers = { ...(options.headers ?? {}) };
  if (session) {
    headers.cookie = session.cookie;
    if (options.method && !['GET', 'HEAD'].includes(options.method)) {
      headers['x-csrf-token'] = session.csrfToken;
    }
  }
  return app.inject({ ...options, headers });
}

async function signup(app, name, email) {
  // Tests create more accounts than the per-IP signup budget by design. Reset
  // only that budget so the suite exercises auth without depending on order.
  const keys = await app.redis.command.keys('murmur:rl:signup:*');
  if (keys.length > 0) await app.redis.command.del(...keys);
  const response = await call(app, {
    method: 'POST',
    url: '/api/auth/signup',
    payload: { email, password: 'correct horse battery staple', displayName: name },
  });
  expect(response.statusCode, response.body).toBe(201);
  const body = response.json();
  return { user: body.user, csrfToken: body.csrfToken, cookie: cookieHeader(response) };
}

function connect(app, session, port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, 'murmur.v1', {
    headers: { cookie: session.cookie, origin: ORIGIN },
  });
  const events = [];
  const waiters = new Set();
  const pending = new Map();

  ws.on('message', (raw) => {
    const frame = JSON.parse(raw.toString());
    if (frame.type === 'ack' || frame.type === 'error') {
      const waiter = pending.get(frame.requestId);
      if (waiter) {
        pending.delete(frame.requestId);
        if (frame.type === 'ack') waiter.resolve(frame);
        else waiter.reject(Object.assign(new Error(frame.payload.message), frame.payload));
      }
    }
    events.push(frame);
    for (const waiter of [...waiters]) {
      if (waiter.predicate(frame)) {
        waiters.delete(waiter);
        clearTimeout(waiter.timer);
        waiter.resolve(frame);
      }
    }
  });

  const client = {
    ws,
    events,
    request(type, payload) {
      const requestId = randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(new Error(`timed out waiting for ${type} ack`));
        }, 10_000);
        pending.set(requestId, {
          resolve: (frame) => {
            clearTimeout(timer);
            resolve(frame);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        ws.send(JSON.stringify({ v: 1, type, requestId, payload }));
      });
    },
    waitFor(predicate, timeoutMs = 10_000) {
      const existing = events.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const waiter = {
          predicate,
          resolve,
          timer: setTimeout(() => {
            waiters.delete(waiter);
            reject(new Error('timed out waiting for socket event'));
          }, timeoutMs),
        };
        waiters.add(waiter);
      });
    },
    close() {
      ws.close();
    },
  };
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve(client));
    ws.once('error', reject);
  });
}

async function createRoom(app, session, overrides = {}) {
  const response = await call(app, {
    method: 'POST',
    url: '/api/rooms',
    payload: {
      name: 'Design systems',
      description: 'A room for the design crew.',
      visibility: 'public',
      colorKey: 'teal',
      ...overrides,
    },
  }, session);
  expect(response.statusCode, response.body).toBe(201);
  return response.json().room;
}

beforeAll(async () => {
  await mkdir(pgDir, { recursive: true });
  await mkdir('/tmp/opencode/murmur-redis-integration', { recursive: true });
  postgres = new EmbeddedPostgres({
    databaseDir: pgDir,
    user: 'murmur',
    password: 'murmur',
    port: PG_PORT,
    persistent: false,
  });
  await postgres.initialise();
  await postgres.start();
  await postgres.createDatabase('murmur');

  const migrationDb = createPool({ connectionString: PG_URL, max: 2 });
  await migrateUp(migrationDb, { logger: { info() {}, error() {} } });
  await migrationDb.close();

  redisProcess = spawn(redisBinary, [
    '--port', String(REDIS_PORT),
    '--bind', '127.0.0.1',
    '--save', '',
    '--appendonly', 'no',
    '--dir', '/tmp/opencode/murmur-redis-integration',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  await waitForRedis(redisProcess);

  appA = await makeApp('integration-a');
  appB = await makeApp('integration-b');
  portA = appA.server.address().port;
  portB = appB.server.address().port;
}, 180_000);

afterAll(async () => {
  await appA?.close().catch(() => {});
  await appB?.close().catch(() => {});
  if (redisProcess && !redisProcess.killed) {
    redisProcess.kill('SIGTERM');
    await new Promise((resolve) => redisProcess.once('exit', resolve));
  }
  await postgres?.stop().catch(() => {});
});

describe('identity and room access', () => {
  it('reports readiness for both instances', async () => {
    for (const app of [appA, appB]) {
      const response = await app.inject({ method: 'GET', url: '/health/ready' });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().status).toBe('ready');
    }
  });

  it('requires CSRF for state-changing requests and enforces private rooms', async () => {
    const owner = await signup(appA, 'Owner One', `owner-${randomUUID()}@example.com`);
    const outsider = await signup(appB, 'Outsider Two', `outsider-${randomUUID()}@example.com`);
    const room = await createRoom(appA, owner, { visibility: 'private', name: 'Secret plans' });

    const withoutCsrf = await appA.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: { cookie: owner.cookie },
      payload: { name: 'No token', visibility: 'public', colorKey: 'rose' },
    });
    expect(withoutCsrf.statusCode).toBe(403);
    expect(withoutCsrf.json().error.code).toBe('CSRF_FAILED');

    const read = await call(appB, { method: 'GET', url: `/api/rooms/${room.id}` }, outsider);
    expect(read.statusCode).toBe(404);

    const join = await call(appB, { method: 'POST', url: `/api/rooms/${room.id}/join`, payload: {} }, outsider);
    expect(join.statusCode).toBe(403);

    const invite = await call(appA, {
      method: 'POST',
      url: `/api/rooms/${room.id}/invites`,
      payload: { expiresInMinutes: 60 },
    }, owner);
    expect(invite.statusCode, invite.body).toBe(201);
    const token = invite.json().token;

    const info = await call(appB, { method: 'GET', url: `/api/invites/${token}` }, outsider);
    expect(info.statusCode, info.body).toBe(200);
    const accepted = await call(appB, {
      method: 'POST',
      url: `/api/invites/${token}/accept`,
      payload: {},
    }, outsider);
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(accepted.json().room.role).toBe('member');
  });
});

describe('messaging over WebSockets', () => {
  it('orders, deduplicates and fans out messages across instances', async () => {
    const alice = await signup(appA, 'Alice Rivera', `alice-${randomUUID()}@example.com`);
    const bob = await signup(appB, 'Bob Chen', `bob-${randomUUID()}@example.com`);
    const room = await createRoom(appA, alice);

    const joined = await call(appB, { method: 'POST', url: `/api/rooms/${room.id}/join`, payload: {} }, bob);
    expect(joined.statusCode, joined.body).toBe(200);

    const aliceSocket = await connect(appA, alice, portA);
    const bobSocket = await connect(appB, bob, portB);
    try {
      const aliceSub = await aliceSocket.request('room.subscribe', { roomId: room.id });
      expect(aliceSub.payload.data.lastSeq).toBe(0);
      await bobSocket.request('room.subscribe', { roomId: room.id });

      const clientMessageId = randomUUID();
      const first = await bobSocket.request('message.send', {
        roomId: room.id,
        clientMessageId,
        body: 'First across instances',
      });
      expect(first.payload.data.duplicate).toBe(false);
      expect(first.payload.data.message.seq).toBe(1);

      const delivered = await aliceSocket.waitFor(
        (frame) => frame.type === 'message.created' && frame.payload.message.id === first.payload.data.message.id,
      );
      expect(delivered.payload.revision).toBe(1);
      expect(delivered.payload.message.body).toBe('First across instances');

      const duplicate = await bobSocket.request('message.send', {
        roomId: room.id,
        clientMessageId,
        body: 'First across instances',
      });
      expect(duplicate.payload.data.duplicate).toBe(true);
      expect(duplicate.payload.data.message.id).toBe(first.payload.data.message.id);

      for (let index = 2; index <= 5; index += 1) {
        const ack = await bobSocket.request('message.send', {
          roomId: room.id,
          clientMessageId: randomUUID(),
          body: `Message ${index}`,
        });
        expect(ack.payload.data.message.seq).toBe(index);
      }

      const history = await call(appA, {
        method: 'GET',
        url: `/api/rooms/${room.id}/messages?limit=10`,
      }, alice);
      expect(history.statusCode, history.body).toBe(200);
      expect(history.json().messages.map((message) => message.seq)).toEqual([1, 2, 3, 4, 5]);
      expect(history.json().messages.map((message) => message.body)).toEqual([
        'First across instances',
        'Message 2',
        'Message 3',
        'Message 4',
        'Message 5',
      ]);

      const changes = await call(appA, {
        method: 'GET',
        url: `/api/rooms/${room.id}/changes?afterRevision=1&limit=50`,
      }, alice);
      expect(changes.statusCode, changes.body).toBe(200);
      expect(changes.json().messages).toHaveLength(4);
      expect(changes.json().cursor).toBe(5);

      const search = await call(appA, {
        method: 'GET',
        url: `/api/rooms/${room.id}/search?q=Message`,
      }, alice);
      expect(search.statusCode, search.body).toBe(200);
      expect(search.json().messages.length).toBeGreaterThanOrEqual(4);
    } finally {
      aliceSocket.close();
      bobSocket.close();
    }
  });

  it('revokes membership and evicts the live subscription', async () => {
    const owner = await signup(appA, 'Nia Owner', `nia-${randomUUID()}@example.com`);
    const member = await signup(appB, 'Sam Member', `sam-${randomUUID()}@example.com`);
    const room = await createRoom(appA, owner, { name: 'Temporary room' });
    await call(appB, { method: 'POST', url: `/api/rooms/${room.id}/join`, payload: {} }, member);

    const memberSocket = await connect(appB, member, portB);
    try {
      await memberSocket.request('room.subscribe', { roomId: room.id });
      const removed = await call(appA, {
        method: 'DELETE',
        url: `/api/rooms/${room.id}/members/${member.user.id}`,
        payload: {},
      }, owner);
      expect(removed.statusCode, removed.body).toBe(200);
      const evicted = await memberSocket.waitFor(
        (frame) => frame.type === 'membership.changed' && frame.payload.roomId === room.id,
      );
      expect(evicted.payload.action).toBe('removed');

      const denied = await memberSocket.request('message.send', {
        roomId: room.id,
        clientMessageId: randomUUID(),
        body: 'should not land',
      }).catch((error) => error);
      expect(denied.code).toBe('FORBIDDEN');
    } finally {
      memberSocket.close();
    }
  });
});
