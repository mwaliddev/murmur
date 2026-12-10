import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import { toHttpError, AppError } from './lib/errors.js';
import { registerSessionAuth } from './lib/session-auth.js';
import { createPool } from './db/pool.js';
import { createRedis, createRateLimiter } from './redis/index.js';
import { createAuthRepository } from './modules/auth/repository.js';
import { createAuthService } from './modules/auth/service.js';
import { createRoomsRepository } from './modules/rooms/repository.js';
import { createRoomsService } from './modules/rooms/service.js';
import { createMessagesRepository } from './modules/messages/repository.js';
import { createMessagesService } from './modules/messages/service.js';
import { createPresenceService } from './modules/presence/service.js';
import { createRealtimeGateway } from './modules/realtime/gateway.js';
import { registerAuthRoutes } from './http/auth.js';
import { registerRoomRoutes } from './http/rooms.js';
import { registerMessageRoutes } from './http/messages.js';
import { registerHealthRoutes } from './http/health.js';
import { metrics } from './observability/metrics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Build a fully-wired Fastify application. Network listeners are not started
 * here, which keeps HTTP integration tests fast and deterministic.
 * @param {{ config: import('./config.js').Config & { allowedOrigins: string[] } }} options
 */
export async function buildApp({ config }) {
  const app = Fastify({
    logger:
      config.NODE_ENV === 'test'
        ? false
        : {
            level: config.LOG_LEVEL,
            redact: {
              paths: [
                'req.headers.cookie',
                'req.headers.authorization',
                'res.headers["set-cookie"]',
                'req.body.password',
                'password',
                'token',
                'err.config.headers.cookie',
              ],
              censor: '[redacted]',
            },
          },
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 16 * 1024,
    genReqId: () => `req_${randomUUID()}`,
    disableRequestLogging: config.NODE_ENV === 'test',
  });

  const db = createPool({
    connectionString: config.DATABASE_URL,
    max: config.DATABASE_POOL_SIZE,
    applicationName: `murmur-${config.INSTANCE_ID}`,
  });
  const redis = createRedis(config);
  const rateLimiter = createRateLimiter(redis);
  const authLimiter = createRateLimiter(redis, { failClosed: true });

  const authRepository = createAuthRepository(db);
  const authService = createAuthService({ repository: authRepository });
  const roomsRepository = createRoomsRepository(db);
  const presence = createPresenceService(redis);
  const roomsService = createRoomsService({ repository: roomsRepository, presence });
  const messagesRepository = createMessagesRepository(db);
  const messagesService = createMessagesService({
    db,
    repository: messagesRepository,
    roomsRepository,
  });

  await app.register(cookie);
  await app.register(cors, {
    credentials: true,
    origin(origin, callback) {
      if (!origin || config.allowedOrigins.includes(origin)) callback(null, true);
      else callback(null, false);
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Requested-With'],
    maxAge: 600,
  });
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'", ...config.allowedOrigins.map((origin) => origin.replace(/^http/, 'ws'))],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        ...(config.NODE_ENV === 'production' ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: config.NODE_ENV === 'production' ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'no-referrer' },
  });

  const sessionAuth = registerSessionAuth(app, {
    authService,
    cookieName: config.SESSION_COOKIE_NAME,
    secure: config.COOKIE_SECURE,
  });

  const gateway = createRealtimeGateway({
    app,
    config,
    authService,
    roomsService,
    messagesService,
    presence,
    rateLimiter,
    redis,
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Request-Id', request.id);
  });

  app.addHook('onResponse', async (request, reply) => {
    const duration = reply.elapsedTime / 1000;
    const route = request.routeOptions.url ?? 'unmatched';
    metrics.httpRequests.inc({
      method: request.method,
      route,
      status: String(reply.statusCode),
    });
    metrics.httpDuration.observe({ route, status: String(reply.statusCode) }, duration);
  });

  app.setErrorHandler((error, request, reply) => {
    const mapped = toHttpError(error);
    const candidate = /** @type {{ code?: string }} */ (error);
    const unavailableCodes = new Set(['ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', '08006', '08003', '57P01', '53300']);
    if (!(error instanceof AppError) && candidate?.code && unavailableCodes.has(candidate.code)) {
      metrics.errors.inc({ subsystem: 'dependency_unavailable' });
      request.log.error({ err: error }, 'dependency unavailable');
      reply.code(503).send({
        error: {
          code: 'UNAVAILABLE',
          message: 'Service temporarily unavailable. Try again.',
          retryable: true,
        },
      });
      return;
    }
    if (mapped.statusCode >= 500) {
      metrics.errors.inc({ subsystem: 'http' });
      request.log.error({ err: error }, 'request failed');
    } else if (mapped.statusCode === 429) {
      metrics.rateLimited.inc({ surface: request.routeOptions.url ?? 'http' });
    }
    const details = /** @type {{ resetMs?: number } | undefined} */ (mapped.body.error.details);
    if (details?.resetMs) {
      reply.header('Retry-After', Math.max(1, Math.ceil(details.resetMs / 1000)));
    }
    reply.code(mapped.statusCode).send(mapped.body);
  });

  app.setNotFoundHandler((request, reply) => {
    if (!request.url.startsWith('/api')) {
      metrics.httpRequests.inc({ method: request.method, route: 'not_found', status: '404' });
    }
    reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Not found.', retryable: false } });
  });

  await registerAuthRoutes(app, { authService, sessionAuth, authLimiter, gateway });
  await registerRoomRoutes(app, { roomsService, gateway, sessionAuth, rateLimiter });
  await registerMessageRoutes(app, { messagesService, roomsService, sessionAuth, rateLimiter });
  await registerHealthRoutes(app, { db, redis, gateway, instanceId: config.INSTANCE_ID });

  if (config.SERVE_WEB) {
    const root = path.resolve(__dirname, '../', config.WEB_DIST);
    await app.register(fastifyStatic, { root, prefix: '/', index: ['index.html'], wildcard: false });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api') && !request.url.startsWith('/ws')) {
        return reply.sendFile('index.html');
      }
      reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Not found.', retryable: false } });
    });
  }

  app.decorate('db', db);
  app.decorate('redis', redis);
  app.decorate('gateway', gateway);
  app.decorate('config', config);

  let closed = false;
  app.addHook('onClose', async () => {
    if (closed) return;
    closed = true;
    await gateway.close().catch(() => {});
    await redis.close().catch(() => {});
    await db.close().catch(() => {});
  });

  return app;
}
