import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.env.LOADTEST_PORT ?? 3100);
const baseUrl = process.env.LOADTEST_URL ?? `http://127.0.0.1:${port}`;
const origin = process.env.LOADTEST_ORIGIN ?? 'http://127.0.0.1:5173';
const runStack = !process.env.LOADTEST_URL;

const HTTP_WORKERS = Number(process.env.LOADTEST_HTTP_WORKERS ?? 20);
const HTTP_REQUESTS = Number(process.env.LOADTEST_HTTP_REQUESTS ?? 50);
const SOCKETS = Number(process.env.LOADTEST_SOCKETS ?? 10);
const MESSAGES_PER_SOCKET = Number(process.env.LOADTEST_MESSAGES ?? 4);
const P95_BUDGET_MS = Number(process.env.LOADTEST_P95_MS ?? 500);

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

async function waitForServer(child) {
  const deadline = Date.now() + 240_000;
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`test server exited early (${child.exitCode})\n${stderr}`);
    }
    try {
      const response = await fetch(`${baseUrl}/health/ready`);
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`test server did not become ready\n${stderr}`);
}

async function login(email, password) {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error(`login failed for ${email}: ${response.status} ${await response.text()}`);
  const body = await response.json();
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
  return { user: body.user, csrfToken: body.csrfToken, cookie };
}

async function pickRoom(session) {
  const response = await fetch(`${baseUrl}/api/rooms`, { headers: { cookie: session.cookie } });
  if (!response.ok) throw new Error(`rooms failed: ${response.status}`);
  const body = await response.json();
  const joined = body.rooms.filter((room) => room.joined);
  if (joined.length === 0) throw new Error('seed data has no joined rooms');
  return joined[0];
}

async function httpPhase(session, room) {
  const latencies = [];
  let errors = 0;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: HTTP_WORKERS }, async (_value, worker) => {
      for (let index = 0; index < HTTP_REQUESTS; index += 1) {
        const at = performance.now();
        try {
          const response = await fetch(
            `${baseUrl}/api/rooms/${room.id}/messages?limit=20&worker=${worker}`,
            { headers: { cookie: session.cookie } },
          );
          if (!response.ok) errors += 1;
          await response.arrayBuffer();
        } catch {
          errors += 1;
        }
        latencies.push(performance.now() - at);
      }
    }),
  );
  const elapsed = (performance.now() - started) / 1000;
  return {
    requests: HTTP_WORKERS * HTTP_REQUESTS,
    errors,
    rps: (HTTP_WORKERS * HTTP_REQUESTS) / elapsed,
    p50: percentile(latencies, 50),
    p95: percentile(latencies, 95),
    p99: percentile(latencies, 99),
  };
}

function connect(session) {
  const url = `${baseUrl.replace(/^http/, 'ws')}/ws`;
  const ws = new WebSocket(url, 'murmur.v1', {
    headers: { cookie: session.cookie, origin },
  });
  const pending = new Map();
  ws.on('message', (raw) => {
    const frame = JSON.parse(raw.toString());
    if (frame.type === 'ack' || frame.type === 'error') {
      const waiter = pending.get(frame.requestId);
      if (!waiter) return;
      pending.delete(frame.requestId);
      if (frame.type === 'ack') waiter.resolve(frame);
      else waiter.reject(new Error(frame.payload.message));
    }
  });
  const ready = new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  return {
    ws,
    ready,
    request(type, payload) {
      const requestId = randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(new Error(`timeout waiting for ${type}`));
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
    close() {
      ws.close();
    },
  };
}

async function socketPhase(sessions, room) {
  const clients = [];
  for (let index = 0; index < SOCKETS; index += 1) {
    const client = connect(sessions[index % sessions.length]);
    await client.ready;
    await client.request('room.subscribe', { roomId: room.id });
    clients.push(client);
  }
  const latencies = [];
  let errors = 0;
  const started = performance.now();
  await Promise.all(
    clients.map(async (client, clientIndex) => {
      for (let index = 0; index < MESSAGES_PER_SOCKET; index += 1) {
        const at = performance.now();
        try {
          await client.request('message.send', {
            roomId: room.id,
            clientMessageId: randomUUID(),
            body: `load ${clientIndex}-${index} ${randomUUID()}`,
          });
        } catch {
          errors += 1;
        }
        latencies.push(performance.now() - at);
      }
    }),
  );
  const elapsed = (performance.now() - started) / 1000;
  for (const client of clients) client.close();
  return {
    messages: SOCKETS * MESSAGES_PER_SOCKET,
    errors,
    perSecond: (SOCKETS * MESSAGES_PER_SOCKET) / elapsed,
    p50: percentile(latencies, 50),
    p95: percentile(latencies, 95),
    p99: percentile(latencies, 99),
  };
}

let child;
try {
  if (runStack) {
    child = spawn(process.execPath, [path.join(root, 'scripts/e2e-server.mjs')], {
      cwd: root,
      env: {
        ...process.env,
        E2E_PORT: String(port),
        E2E_PG_DIR: '/tmp/opencode/murmur-load-pg',
        E2E_PG_PORT: '55438',
        E2E_REDIS_PORT: '56384',
        E2E_ORIGIN: origin,
      },
      stdio: ['ignore', 'inherit', 'pipe'],
    });
    await waitForServer(child);
  }

  const alice = await login('alice@murmur.local', 'murmur-demo-pass-123');
  const bob = await login('bob@murmur.local', 'murmur-demo-pass-123');
  const room = await pickRoom(alice);
  console.info(`load target ${baseUrl} room "${room.name}"`);

  const http = await httpPhase(alice, room);
  console.info('HTTP history', http);
  const sockets = await socketPhase([alice, bob], room);
  console.info('WebSocket sends', sockets);

  const failed =
    http.errors / Math.max(1, http.requests) > 0.01 ||
    sockets.errors / Math.max(1, sockets.messages) > 0.01 ||
    http.p95 > P95_BUDGET_MS ||
    sockets.p95 > P95_BUDGET_MS;
  if (failed) {
    console.error(`LOAD TEST FAILED (p95 budget ${P95_BUDGET_MS}ms)`);
    process.exitCode = 1;
  } else {
    console.info(`load test passed (p95 budget ${P95_BUDGET_MS}ms)`);
  }
} finally {
  if (child && child.exitCode === null) {
    console.info(`stopping test stack pid=${child.pid} signal=${child.kill('SIGTERM')}`);
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 20_000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve(undefined);
      });
    });
    if (child.exitCode === null) child.kill('SIGKILL');
  }
}
