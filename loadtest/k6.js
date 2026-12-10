// k6 load profile for a deployed Murmur instance.
//
//   BASE_URL=https://murmur.example.com \
//   K6_EMAIL=alice@murmur.local K6_PASSWORD=... k6 run loadtest/k6.js
//
// For a local run, start the stack (npm run dev:services, npm run seed, npm run dev)
// and use BASE_URL=http://127.0.0.1:3000. Seeded demo accounts only work locally.
import http from 'k6/http';
import ws from 'k6/ws';
import { check, sleep } from 'k6';
import { Trend, Rate } from 'k6/metrics';
import { randomUUID } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';

const baseUrl = __ENV.BASE_URL || 'http://127.0.0.1:3000';
const origin = __ENV.ORIGIN || 'http://localhost:5173';
const email = __ENV.K6_EMAIL || 'alice@murmur.local';
const password = __ENV.K6_PASSWORD || 'murmur-demo-pass-123';

export const historyLatency = new Trend('history_latency');
export const socketAckLatency = new Trend('socket_ack_latency');
export const socketErrors = new Rate('socket_errors');

export const options = {
  scenarios: {
    history: {
      executor: 'constant-vus',
      vus: Number(__ENV.HTTP_VUS || 20),
      duration: __ENV.DURATION || '30s',
      exec: 'history',
    },
    realtime: {
      executor: 'constant-vus',
      vus: Number(__ENV.SOCKET_VUS || 10),
      duration: __ENV.DURATION || '30s',
      exec: 'realtime',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    history_latency: ['p(95)<500'],
    socket_ack_latency: ['p(95)<500'],
    socket_errors: ['rate<0.01'],
  },
};

function login() {
  const response = http.post(
    `${baseUrl}/api/auth/login`,
    JSON.stringify({ email, password }),
    { headers: { 'content-type': 'application/json', origin } },
  );
  check(response, { 'login ok': (result) => result.status === 200 });
  const body = response.json();
  const cookies = response.cookies || {};
  const cookie = Object.entries(cookies)
    .map(([name, values]) => `${name}=${values[0].value}`)
    .join('; ');
  return { cookie, csrfToken: body.csrfToken, user: body.user };
}

function joinedRoom(session) {
  const response = http.get(`${baseUrl}/api/rooms`, { headers: { cookie: session.cookie } });
  const rooms = response.json().rooms.filter((room) => room.joined);
  return rooms[0];
}

export function history() {
  const session = login();
  const room = joinedRoom(session);
  if (!room) return;
  const response = http.get(
    `${baseUrl}/api/rooms/${room.id}/messages?limit=20`,
    { headers: { cookie: session.cookie }, tags: { name: 'history' } },
  );
  historyLatency.add(response.timings.duration);
  check(response, { 'history ok': (result) => result.status === 200 });
  sleep(0.5);
}

export function realtime() {
  const session = login();
  const room = joinedRoom(session);
  if (!room) return;
  const wsUrl = `${baseUrl.replace(/^http/, 'ws')}/ws`;
  const response = ws.connect(
    wsUrl,
    { headers: { cookie: session.cookie, origin }, protocols: ['murmur.v1'] },
    (socket) => {
      socket.on('message', (raw) => {
        const frame = JSON.parse(raw);
        if (frame.type === 'ack' && frame.payload?.type === 'room.subscribe') {
          const sentAt = Date.now();
          socket.send(JSON.stringify({
            v: 1,
            type: 'message.send',
            requestId: `msg-${randomUUID()}`,
            payload: {
              roomId: room.id,
              clientMessageId: randomUUID(),
              body: `k6 load ${randomUUID()}`,
            },
          }));
          socket.__sentAt = sentAt;
        }
        if (frame.type === 'ack' && frame.payload?.type === 'message.send') {
          socketAckLatency.add(Date.now() - (socket.__sentAt || Date.now()));
          socketErrors.add(false);
        }
        if (frame.type === 'error') socketErrors.add(true);
      });
      socket.send(JSON.stringify({
        v: 1,
        type: 'room.subscribe',
        requestId: `sub-${randomUUID()}`,
        payload: { roomId: room.id },
      }));
      socket.setTimeout(() => socket.close(), 5_000);
    },
  );
  check(response, { 'websocket connected': (result) => result && result.status === 101 });
  sleep(1);
}
