import { randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import {
  LIMITS,
  RATE_LIMITS,
  PROTOCOL_VERSION,
  parseClientFrame,
} from '@murmur/shared';
import { AppError, errors } from '../../lib/errors.js';
import { metrics } from '../../observability/metrics.js';
import { createFanout } from './fanout.js';

/**
 * @typedef {object} Connection
 * @property {string} id
 * @property {WebSocket} socket
 * @property {string} userId
 * @property {string} sessionId
 * @property {string} displayName
 * @property {string} avatarInitials
 * @property {Set<string>} rooms
 * @property {Set<string>} typingRooms
 * @property {boolean} alive
 * @property {string} ip
 */

/**
 * @param {{
 *   app: import('fastify').FastifyInstance,
 *   config: import('../../config.js').Config & { allowedOrigins: string[] },
 *   authService: import('../auth/service.js').AuthService,
 *   roomsService: import('../rooms/service.js').RoomsService,
 *   messagesService: import('../messages/service.js').MessagesService,
 *   presence: import('../presence/service.js').PresenceService,
 *   rateLimiter: ReturnType<typeof import('../../redis/index.js').createRateLimiter>,
 *   redis: import('../../redis/index.js').RedisClients,
 * }} options
 */
export function createRealtimeGateway(options) {
  const { app, config, authService, roomsService, messagesService, presence, rateLimiter, redis } =
    options;

  /** @type {Map<string, Connection>} */
  const connections = new Map();
  /** @type {Map<string, Set<string>>} */
  const roomSubscriptions = new Map();
  /** @type {Map<string, Set<string>>} */
  const userConnections = new Map();
  let shuttingDown = false;
  /** @type {Set<string>} */
  const slowConsumers = new Set();

  const fanout = createFanout({
    redis,
    instanceId: config.INSTANCE_ID,
    onRoomEvent: (roomId, event, excludeConnectionId) => {
      broadcastRoom(roomId, event.type, event.payload, excludeConnectionId);
    },
    onUserEvent: (userId, event) => {
      handleUserEvent(userId, event);
    },
    onRedisResync: () => {
      // Live fan-out may have gaps after a reconnect. Ask every local client to
      // catch up from PostgreSQL, including clients in quiet rooms.
      for (const connection of connections.values()) {
        sendFrame(connection, 'error', null, {
          code: 'RESYNC_REQUIRED',
          message: 'Live delivery resumed. Catching up.',
          retryable: true,
        });
      }
      for (const connection of connections.values()) {
        for (const roomId of connection.rooms) {
          void presence.refresh(roomId, connection.userId, connection.id).catch(() => {});
        }
      }
    },
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: LIMITS.socketFrameBytes,
    perMessageDeflate: false,
    handleProtocols(protocols) {
      return protocols.has('murmur.v1') ? 'murmur.v1' : false;
    },
  });

  /**
   * @param {Connection} connection
   * @param {string} type
   * @param {string | null} requestId
   * @param {Record<string, unknown>} payload
   */
  function sendFrame(connection, type, requestId, payload) {
    const socket = connection.socket;
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > LIMITS.socketBufferBytes) {
      metrics.errors.inc({ subsystem: 'slow_consumer' });
      slowConsumers.add(connection.id);
      socket.close(1013, 'Slow consumer');
      return;
    }
    const frame = { v: PROTOCOL_VERSION, type, requestId, payload };
    try {
      socket.send(JSON.stringify(frame));
      if (type !== 'ack' && type !== 'error') {
        metrics.deliveries.inc({ outcome: 'sent' });
      }
    } catch (error) {
      metrics.errors.inc({ subsystem: 'socket_send' });
      console.error(JSON.stringify({ level: 'error', msg: 'socket_send_failed', error: /** @type {Error} */ (error).message }));
    }
  }

  /**
   * @param {Connection} connection
   * @param {string} type
   * @param {string} requestId
   * @param {Record<string, unknown>} data
   */
  function sendAck(connection, type, requestId, data) {
    sendFrame(connection, 'ack', requestId, { ok: true, type, data });
  }

  /**
   * @param {Connection} connection
   * @param {string | null} requestId
   * @param {{ code: string, message: string, retryable?: boolean, details?: unknown }} error
   */
  function sendError(connection, requestId, error) {
    sendFrame(connection, 'error', requestId, {
      code: error.code,
      message: error.message,
      retryable: Boolean(error.retryable),
      ...(error.details ? { details: error.details } : {}),
    });
  }

  /**
   * @param {string} roomId
   * @param {string} type
   * @param {Record<string, unknown>} payload
   * @param {string} [excludeConnectionId]
   */
  function broadcastRoom(roomId, type, payload, excludeConnectionId) {
    const subscribers = roomSubscriptions.get(roomId);
    if (!subscribers) return;
    for (const connectionId of subscribers) {
      if (connectionId === excludeConnectionId) continue;
      const connection = connections.get(connectionId);
      if (connection) sendFrame(connection, type, null, payload);
    }
  }

  /** @param {string} userId @param {{ type: string, payload: Record<string, unknown> }} event */
  function handleUserEvent(userId, event) {
    if (event.type === 'session.revoked') {
      const sessionId = /** @type {string | undefined} */ (event.payload.sessionId);
      for (const connection of [...(userConnections.get(userId) ?? [])]) {
        const current = connections.get(connection);
        if (!current) continue;
        if (!sessionId || current.sessionId === sessionId) {
          current.socket.close(4401, 'Session ended');
        }
      }
    }
    if (event.type === 'membership.revoked') {
      const roomId = /** @type {string} */ (event.payload.roomId);
      for (const connectionId of [...(userConnections.get(userId) ?? [])]) {
        const connection = connections.get(connectionId);
        if (!connection) continue;
        void unsubscribe(connection, roomId, { announce: false });
        sendFrame(connection, 'membership.changed', null, {
          ...event.payload,
          type: undefined,
        });
      }
    }
  }

  /**
   * @param {Connection} connection
   * @param {string} roomId
   * @param {{ announce?: boolean }} [options]
   */
  async function unsubscribe(connection, roomId, options = {}) {
    const subscribers = roomSubscriptions.get(roomId);
    subscribers?.delete(connection.id);
    if (subscribers?.size === 0) roomSubscriptions.delete(roomId);
    const wasSubscribed = connection.rooms.delete(roomId);
    connection.typingRooms.delete(roomId);
    if (!wasSubscribed) return;
    try {
      const wasOnline = (await presence.onlineUsers(roomId)).includes(connection.userId);
      await presence.remove(roomId, connection.userId, connection.id);
      if (wasOnline && options.announce !== false) {
        const users = await presence.onlineUsers(roomId);
        if (!users.includes(connection.userId)) {
          await fanout.publishRoom(roomId, {
            type: 'presence.changed',
            payload: {
              roomId,
              userId: connection.userId,
              displayName: connection.displayName,
              online: false,
              onlineCount: users.length,
            },
          });
        }
      }
    } catch (error) {
      metrics.errors.inc({ subsystem: 'presence_remove' });
      console.error(JSON.stringify({ level: 'warn', msg: 'presence_remove_failed', error: /** @type {Error} */ (error).message }));
    }
  }

  /**
   * @param {Connection} connection
   * @param {string} roomId
   */
  async function subscribe(connection, roomId) {
    await roomsService.requireMember(roomId, connection.userId);
    const existing = connection.rooms.has(roomId);
    connection.rooms.add(roomId);
    let subscribers = roomSubscriptions.get(roomId);
    if (!subscribers) {
      subscribers = new Set();
      roomSubscriptions.set(roomId, subscribers);
    }
    subscribers.add(connection.id);
    let onlineCount = 0;
    let onlineUserIds = [];
    let newlyOnline = false;
    try {
      const before = await presence.onlineUsers(roomId);
      newlyOnline = !before.includes(connection.userId);
      await presence.add(roomId, connection.userId, connection.id);
      onlineUserIds = newlyOnline ? [...before, connection.userId] : before;
      onlineCount = onlineUserIds.length;
    } catch {
      metrics.errors.inc({ subsystem: 'presence_add' });
    }
    const room = await roomsService.getRoom(roomId, connection.userId);
    if (newlyOnline) {
      await fanout.publishRoom(roomId, {
        type: 'presence.changed',
        payload: {
          roomId,
          userId: connection.userId,
          displayName: connection.displayName,
          online: true,
          onlineCount,
        },
      });
    }
    return {
      roomId,
      revision: room.revision,
      lastSeq: room.lastSeq,
      onlineCount,
      onlineUserIds,
      alreadySubscribed: existing,
      room,
    };
  }

  /**
   * @param {Connection} connection
   * @param {string} key
   * @param {{ limit: number, windowSeconds: number }} policy
   */
  async function enforce(connection, key, policy) {
    const result = await rateLimiter.consume(
      `ws:${connection.userId}:${key}`,
      policy.limit,
      policy.windowSeconds,
    );
    if (!result.allowed) {
      metrics.rateLimited.inc({ surface: `ws_${key}` });
      throw errors.rateLimited('Slow down a moment and try again.', result.resetMs);
    }
  }

  /**
   * @param {Connection} connection
   * @param {string} type
   * @param {string} requestId
   * @param {Record<string, any>} payload
   */
  async function handleEvent(connection, type, requestId, payload) {
    if (type === 'room.subscribe') {
      const result = await subscribe(connection, payload.roomId);
      sendAck(connection, type, requestId, {
        roomId: result.roomId,
        revision: result.revision,
        lastSeq: result.lastSeq,
        onlineCount: result.onlineCount,
        onlineUserIds: result.onlineUserIds,
        room: result.room,
      });
      return;
    }

    if (type === 'message.send') {
      await enforce(connection, 'message', RATE_LIMITS.messageSend);
      const result = await messagesService.send({
        roomId: payload.roomId,
        userId: connection.userId,
        clientMessageId: payload.clientMessageId,
        body: payload.body,
      });
      metrics.messages.inc({ kind: result.duplicate ? 'duplicate' : 'created' });
      const startedAt = Date.parse(result.message.createdAt);
      sendAck(connection, type, requestId, {
        message: result.message,
        duplicate: result.duplicate,
      });
      if (!result.duplicate) {
        await fanout.publishRoom(payload.roomId, {
          type: 'message.created',
          payload: { message: result.message, revision: result.revision },
        });
        if (Number.isFinite(startedAt)) {
          metrics.deliveryLatency.observe(Math.max(0, (Date.now() - startedAt) / 1000));
        }
      }
      return;
    }

    if (type === 'message.edit') {
      await enforce(connection, 'message', RATE_LIMITS.messageSend);
      const result = await messagesService.edit({
        roomId: payload.roomId,
        userId: connection.userId,
        messageId: payload.messageId,
        body: payload.body,
      });
      metrics.messages.inc({ kind: 'edited' });
      sendAck(connection, type, requestId, { message: result.message });
      await fanout.publishRoom(payload.roomId, {
        type: 'message.updated',
        payload: { message: result.message, revision: result.revision },
      });
      return;
    }

    if (type === 'message.delete') {
      await enforce(connection, 'message', RATE_LIMITS.messageSend);
      const result = await messagesService.remove({
        roomId: payload.roomId,
        userId: connection.userId,
        messageId: payload.messageId,
      });
      metrics.messages.inc({ kind: 'deleted' });
      sendAck(connection, type, requestId, { message: result.message });
      if (!result.alreadyDeleted) {
        await fanout.publishRoom(payload.roomId, {
          type: 'message.deleted',
          payload: { message: result.message, revision: result.revision },
        });
      }
      return;
    }

    if (type === 'typing.start' || type === 'typing.stop') {
      await enforce(connection, 'typing', RATE_LIMITS.typing);
      await roomsService.requireMember(payload.roomId, connection.userId);
      const typing = type === 'typing.start';
      if (typing) connection.typingRooms.add(payload.roomId);
      else connection.typingRooms.delete(payload.roomId);
      const expiresAt = new Date(Date.now() + LIMITS.typingTtlMs).toISOString();
      await fanout.publishRoom(
        payload.roomId,
        {
          type: 'typing.changed',
          payload: {
            roomId: payload.roomId,
            userId: connection.userId,
            displayName: connection.displayName,
            typing,
            expiresAt,
          },
        },
        { excludeConnectionId: connection.id },
      );
      sendAck(connection, type, requestId, { roomId: payload.roomId, typing, expiresAt });
      return;
    }

    if (type === 'read.update') {
      await enforce(connection, 'read', RATE_LIMITS.read);
      const result = await roomsService.markRead(payload.roomId, connection.userId, payload.seq);
      sendAck(connection, type, requestId, { roomId: payload.roomId, seq: result.seq });
      return;
    }

    throw errors.validation('Unsupported event type.');
  }

  /**
   * @param {WebSocket} socket
   * @param {import('node:http').IncomingMessage} request
   * @param {{ userId: string, sessionId: string, displayName: string, avatarInitials: string }} auth
   * @param {string} ip
   */
  function onConnection(socket, request, auth, ip) {
    const connection = {
      id: randomUUID(),
      socket,
      userId: auth.userId,
      sessionId: auth.sessionId,
      displayName: auth.displayName,
      avatarInitials: auth.avatarInitials,
      rooms: new Set(),
      typingRooms: new Set(),
      alive: true,
      ip,
    };
    connections.set(connection.id, connection);
    metrics.wsConnectionsActive.inc();
    metrics.wsConnectionsTotal.inc();
    let userSet = userConnections.get(auth.userId);
    if (!userSet) {
      userSet = new Set();
      userConnections.set(auth.userId, userSet);
    }
    userSet.add(connection.id);
    void presence
      .markConnection(auth.userId)
      .then((isReconnect) => {
        if (isReconnect) metrics.wsReconnects.inc();
      })
      .catch(() => {});

    const log = app.log.child({ connectionId: connection.id, userId: auth.userId });
    log.info({ ip, remoteAddress: request.socket.remoteAddress }, 'websocket connected');

    socket.on('pong', () => {
      connection.alive = true;
    });

    socket.on('message', (data, isBinary) => {
      if (isBinary) {
        sendError(connection, null, { code: 'INVALID_FRAME', message: 'Binary frames are not supported.' });
        return;
      }
      let parsedJson;
      try {
        parsedJson = JSON.parse(data.toString());
      } catch {
        sendError(connection, null, { code: 'INVALID_FRAME', message: 'Frame must be valid JSON.' });
        return;
      }
      const requestId =
        parsedJson && typeof parsedJson.requestId === 'string' ? parsedJson.requestId : null;
      const parsed = parseClientFrame(parsedJson);
      if (!parsed.success) {
        const issues = parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        sendError(connection, requestId, {
          code: 'INVALID_FRAME',
          message: 'Frame validation failed.',
          details: issues,
        });
        return;
      }
      void handleEvent(connection, parsed.data.type, parsed.data.requestId, parsed.data.payload).catch(
        (error) => {
          if (error instanceof AppError) {
            if (error.statusCode === 503) metrics.errors.inc({ subsystem: 'ws_unavailable' });
            sendError(connection, parsed.data.requestId, {
              code: error.code,
              message: error.message,
              retryable: error.retryable,
              details: error.details,
            });
            return;
          }
          const candidate = /** @type {{ code?: string }} */ (error);
          metrics.errors.inc({ subsystem: 'ws_handler' });
          log.error({ err: error }, 'websocket event failed');
          if (candidate?.code?.startsWith('08') || candidate?.code === 'ECONNREFUSED') {
            sendError(connection, parsed.data.requestId, {
              code: 'UNAVAILABLE',
              message: 'Service temporarily unavailable. Try again.',
              retryable: true,
            });
            return;
          }
          sendError(connection, parsed.data.requestId, {
            code: 'INTERNAL',
            message: 'Something went wrong. Try again.',
            retryable: true,
          });
        },
      );
    });

    socket.on('close', () => {
      void cleanup(connection);
    });

    socket.on('error', (error) => {
      metrics.errors.inc({ subsystem: 'socket' });
      log.warn({ err: error }, 'websocket error');
    });
  }

  /** @param {Connection} connection */
  async function cleanup(connection) {
    if (!connections.has(connection.id)) return;
    connections.delete(connection.id);
    metrics.wsConnectionsActive.dec();
    userConnections.get(connection.userId)?.delete(connection.id);
    if (userConnections.get(connection.userId)?.size === 0) {
      userConnections.delete(connection.userId);
    }
    // Stop typing before unsubscribing, otherwise the room set is already cleared.
    for (const roomId of [...connection.typingRooms]) {
      await fanout
        .publishRoom(roomId, {
          type: 'typing.changed',
          payload: {
            roomId,
            userId: connection.userId,
            displayName: connection.displayName,
            typing: false,
            expiresAt: new Date().toISOString(),
          },
        })
        .catch(() => {});
    }
    connection.typingRooms.clear();
    for (const roomId of [...connection.rooms]) {
      await unsubscribe(connection, roomId).catch(() => {});
    }
  }

  const heartbeat = setInterval(() => {
    for (const connection of connections.values()) {
      if (!connection.alive) {
        slowConsumers.delete(connection.id);
        connection.socket.terminate();
        continue;
      }
      connection.alive = false;
      try {
        connection.socket.ping();
      } catch {
        connection.socket.terminate();
      }
      for (const roomId of connection.rooms) {
        void presence.refresh(roomId, connection.userId, connection.id).catch(() => {});
      }
    }
  }, LIMITS.heartbeatIntervalMs);
  heartbeat.unref();

  /**
   * Authenticate and accept an HTTP upgrade.
   * @param {import('node:http').IncomingMessage} request
   * @param {import('node:stream').Duplex} socket
   * @param {Buffer} head
   */
  async function handleUpgrade(request, socket, head) {
    /** @param {number} status @param {string} message */
    const reject = (status, message) => {
      socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroy();
    };
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname !== '/ws') return reject(404, 'Not Found');
      const origin = request.headers.origin;
      if (!origin) {
        if (config.NODE_ENV !== 'test' && config.NODE_ENV !== 'development') {
          return reject(403, 'Forbidden');
        }
      } else if (!config.allowedOrigins.includes(origin)) {
        return reject(403, 'Forbidden');
      }
      const ip = getClientIp(request, config.TRUST_PROXY);
      const limit = await rateLimiter.consume(
        `ws-connect:${ip}`,
        RATE_LIMITS.socketConnect.limit,
        RATE_LIMITS.socketConnect.windowSeconds,
      );
      if (!limit.allowed) {
        metrics.rateLimited.inc({ surface: 'ws_connect' });
        return reject(429, 'Too Many Requests');
      }
      let cookies = {};
      try {
        cookies = app.parseCookie(request.headers.cookie ?? '');
      } catch {
        return reject(400, 'Bad Request');
      }
      const token = cookies[config.SESSION_COOKIE_NAME];
      if (!token) return reject(401, 'Unauthorized');
      const auth = await authService.authenticate(token);
      wss.handleUpgrade(request, socket, head, (ws) => {
        onConnection(
          ws,
          request,
          {
            userId: auth.user.id,
            sessionId: auth.sessionId,
            displayName: auth.user.displayName,
            avatarInitials: auth.user.avatarInitials,
          },
          ip,
        );
      });
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 401) return reject(401, 'Unauthorized');
      app.log.warn({ err: error }, 'websocket upgrade failed');
      reject(503, 'Service Unavailable');
    }
  }

  app.server.on('upgrade', (request, socket, head) => {
    if (shuttingDown) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    void handleUpgrade(request, socket, head);
  });

  /** @param {string} userId @param {string} roomId */
  async function revokeMembership(userId, roomId) {
    for (const connectionId of [...(userConnections.get(userId) ?? [])]) {
      const connection = connections.get(connectionId);
      if (connection) await unsubscribe(connection, roomId, { announce: false });
    }
    await fanout.publishUser(userId, {
      type: 'membership.revoked',
      payload: { roomId },
    });
  }

  /** @param {string} userId @param {string} sessionId */
  async function revokeSession(userId, sessionId) {
    await fanout.publishUser(userId, {
      type: 'session.revoked',
      payload: { sessionId },
    });
  }

  /** @param {string} userId */
  async function revokeUserSessions(userId) {
    await fanout.publishUser(userId, {
      type: 'session.revoked',
      payload: {},
    });
  }

  /** @param {string} roomId @param {Record<string, unknown>} payload */
  async function publishMembershipChanged(roomId, payload) {
    await fanout.publishRoom(roomId, { type: 'membership.changed', payload });
  }

  async function start() {
    await fanout.start();
  }

  async function close() {
    shuttingDown = true;
    clearInterval(heartbeat);
    shuttingDown = true;
    for (const connection of connections.values()) {
      try {
        connection.socket.close(1001, 'Server shutting down');
      } catch {
        connection.socket.terminate();
      }
    }
    const deadline = Date.now() + 5_000;
    while (connections.size > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    for (const connection of connections.values()) connection.socket.terminate();
    await Promise.race([
      fanout.close(),
      new Promise((resolve) => setTimeout(resolve, 2_000)),
    ]);
    await Promise.race([
      new Promise((resolve) => wss.close(() => resolve(undefined))),
      new Promise((resolve) => setTimeout(resolve, 2_000)),
    ]);
    slowConsumers.clear();
  }

  /** @param {string} userId @param {string} displayName @param {string} avatarInitials */
  function updateIdentity(userId, displayName, avatarInitials) {
    for (const connectionId of userConnections.get(userId) ?? []) {
      const connection = connections.get(connectionId);
      if (!connection) continue;
      connection.displayName = displayName;
      connection.avatarInitials = avatarInitials;
    }
  }

  return {
    start,
    close,
    fanout,
    revokeMembership,
    revokeSession,
    revokeUserSessions,
    publishMembershipChanged,
    updateIdentity,
    get connectionCount() {
      return connections.size;
    },
    get subscriptionCount() {
      let count = 0;
      for (const value of roomSubscriptions.values()) count += value.size;
      return count;
    },
  };
}

/**
 * @param {import('node:http').IncomingMessage} request
 * @param {boolean} trustProxy
 */
function getClientIp(request, trustProxy) {
  if (trustProxy) {
    const forwarded = request.headers['x-forwarded-for'];
    const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    if (value) return value.split(',')[0].trim();
  }
  return request.socket.remoteAddress ?? 'unknown';
}

/** @typedef {ReturnType<typeof createRealtimeGateway>} RealtimeGateway */
