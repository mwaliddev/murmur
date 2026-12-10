import {
  changesQuerySchema,
  paginationSchema,
  readUpdateSchema,
  searchQuerySchema,
  uuidSchema,
  z,
} from '@murmur/shared';
import { errors } from '../lib/errors.js';
import { parseOrThrow } from '../lib/validate.js';
import { metrics } from '../observability/metrics.js';

const roomParams = z.object({ roomId: uuidSchema });

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{
 *   messagesService: import('../modules/messages/service.js').MessagesService,
 *   roomsService: import('../modules/rooms/service.js').RoomsService,
 *   sessionAuth: import('../lib/session-auth.js').SessionAuth,
 *   rateLimiter: ReturnType<typeof import('../redis/index.js').createRateLimiter>,
 * }} options
 */
export async function registerMessageRoutes(app, options) {
  const { messagesService, roomsService, sessionAuth, rateLimiter } = options;

  app.get('/api/rooms/:roomId/messages', {
    preHandler: [sessionAuth.requireAuth],
    handler: async (request) => {
      const { roomId } = parseOrThrow(roomParams, request.params);
      const query = parseOrThrow(paginationSchema, request.query ?? {});
      return messagesService.history({
        roomId,
        userId: request.auth.user.id,
        before: query.before,
        limit: query.limit,
      });
    },
  });

  app.get('/api/rooms/:roomId/changes', {
    preHandler: [sessionAuth.requireAuth],
    handler: async (request) => {
      const { roomId } = parseOrThrow(roomParams, request.params);
      const query = parseOrThrow(changesQuerySchema, request.query ?? {});
      metrics.resyncs.inc();
      return messagesService.changes({
        roomId,
        userId: request.auth.user.id,
        afterRevision: query.afterRevision,
        limit: query.limit,
      });
    },
  });

  app.get('/api/rooms/:roomId/search', {
    preHandler: [sessionAuth.requireAuth],
    handler: async (request) => {
      const { roomId } = parseOrThrow(roomParams, request.params);
      const query = parseOrThrow(searchQuerySchema, request.query ?? {});
      const limited = await rateLimiter.consume(
        `search:${request.auth.user.id}`,
        30,
        60,
      );
      if (!limited.allowed) {
        throw errors.rateLimited('Search is going too fast. Try again shortly.', limited.resetMs);
      }
      const messages = await messagesService.search({
        roomId,
        userId: request.auth.user.id,
        query: query.q,
        limit: query.limit,
      });
      return { messages, query: query.q };
    },
  });

  app.post('/api/rooms/:roomId/read', {
    preHandler: [sessionAuth.requireAuth, sessionAuth.requireCsrf],
    handler: async (request) => {
      const { roomId } = parseOrThrow(roomParams, request.params);
      const { seq } = parseOrThrow(readUpdateSchema, request.body);
      return roomsService.markRead(roomId, request.auth.user.id, seq);
    },
  });
}
