import {
  createInviteSchema,
  createRoomSchema,
  inviteTokenSchema,
  removeMemberSchema,
  updateRoleSchema,
  updateRoomSchema,
  uuidSchema,
  z,
} from '@murmur/shared';
import { parseOrThrow } from '../lib/validate.js';
import { errors } from '../lib/errors.js';

const roomParams = z.object({ roomId: uuidSchema });
const memberParams = z.object({ roomId: uuidSchema, userId: uuidSchema });
const inviteParams = z.object({ token: inviteTokenSchema });

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{
 *   roomsService: import('../modules/rooms/service.js').RoomsService,
 *   gateway: import('../modules/realtime/gateway.js').RealtimeGateway,
 *   sessionAuth: import('../lib/session-auth.js').SessionAuth,
 *   rateLimiter: ReturnType<typeof import('../redis/index.js').createRateLimiter>,
 * }} options
 */
export async function registerRoomRoutes(app, options) {
  const { roomsService, gateway, sessionAuth, rateLimiter } = options;

  /**
   * @param {string} key
   * @param {{ limit: number, windowSeconds: number }} policy
   */
  async function limit(key, policy) {
    const result = await rateLimiter.consume(key, policy.limit, policy.windowSeconds);
    if (!result.allowed) throw errors.rateLimited('Too many requests. Try again shortly.', result.resetMs);
  }

  app.get('/api/rooms', {
    preHandler: [sessionAuth.requireAuth],
    handler: async (request) => ({ rooms: await roomsService.listRooms(request.auth.user.id) }),
  });

  app.post('/api/rooms', {
    preHandler: [sessionAuth.requireAuth, sessionAuth.requireCsrf],
    handler: async (request, reply) => {
      const input = parseOrThrow(createRoomSchema, request.body);
      await limit(`room-create:${request.auth.user.id}`, { limit: 20, windowSeconds: 3_600 });
      const result = await roomsService.createRoom(input, request.auth.user.id);
      reply.code(201);
      return { room: result.room };
    },
  });

  app.get('/api/rooms/:roomId', {
    preHandler: [sessionAuth.requireAuth],
    handler: async (request) => {
      const { roomId } = parseOrThrow(roomParams, request.params);
      return { room: await roomsService.getRoom(roomId, request.auth.user.id) };
    },
  });

  app.patch('/api/rooms/:roomId', {
    preHandler: [sessionAuth.requireAuth, sessionAuth.requireCsrf],
    handler: async (request) => {
      const { roomId } = parseOrThrow(roomParams, request.params);
      const input = parseOrThrow(updateRoomSchema, request.body);
      return { room: await roomsService.updateRoom(roomId, request.auth.user.id, input) };
    },
  });

  app.get('/api/rooms/:roomId/members', {
    preHandler: [sessionAuth.requireAuth],
    handler: async (request) => {
      const { roomId } = parseOrThrow(roomParams, request.params);
      return { members: await roomsService.members(roomId, request.auth.user.id) };
    },
  });

  app.post('/api/rooms/:roomId/join', {
    preHandler: [sessionAuth.requireAuth, sessionAuth.requireCsrf],
    handler: async (request) => {
      const { roomId } = parseOrThrow(roomParams, request.params);
      const result = await roomsService.join(roomId, request.auth.user.id);
      if (result.changed) {
        await gateway.publishMembershipChanged(roomId, {
          roomId,
          userId: request.auth.user.id,
          role: 'member',
          action: 'joined',
          actorId: request.auth.user.id,
        });
      }
      return { room: result.room, joined: true };
    },
  });

  app.post('/api/rooms/:roomId/leave', {
    preHandler: [sessionAuth.requireAuth, sessionAuth.requireCsrf],
    handler: async (request) => {
      const { roomId } = parseOrThrow(roomParams, request.params);
      const member = await roomsService.leave(roomId, request.auth.user.id);
      await gateway.publishMembershipChanged(roomId, {
        roomId,
        userId: member.userId,
        role: null,
        action: 'left',
        actorId: request.auth.user.id,
      });
      await gateway.revokeMembership(member.userId, roomId);
      return { ok: true };
    },
  });

  app.delete('/api/rooms/:roomId/members/:userId', {
    preHandler: [sessionAuth.requireAuth, sessionAuth.requireCsrf],
    handler: async (request) => {
      const { roomId, userId } = parseOrThrow(memberParams, request.params);
      parseOrThrow(removeMemberSchema, request.body ?? {});
      const result = await roomsService.removeMember(roomId, request.auth.user.id, userId);
      await gateway.publishMembershipChanged(roomId, {
        roomId,
        userId,
        role: null,
        action: 'removed',
        actorId: request.auth.user.id,
      });
      await gateway.revokeMembership(userId, roomId);
      return { ok: true, removed: result.userId };
    },
  });

  app.patch('/api/rooms/:roomId/members/:userId', {
    preHandler: [sessionAuth.requireAuth, sessionAuth.requireCsrf],
    handler: async (request) => {
      const { roomId, userId } = parseOrThrow(memberParams, request.params);
      const { role } = parseOrThrow(updateRoleSchema, request.body);
      const result = await roomsService.setRole(roomId, request.auth.user.id, userId, role);
      if (result.changed) {
        await gateway.publishMembershipChanged(roomId, {
          roomId,
          userId,
          role,
          action: 'role_changed',
          actorId: request.auth.user.id,
        });
      }
      return { ok: true, role };
    },
  });

  app.get('/api/rooms/:roomId/invites', {
    preHandler: [sessionAuth.requireAuth],
    handler: async (request) => {
      const { roomId } = parseOrThrow(roomParams, request.params);
      return { invites: await roomsService.listInvites(roomId, request.auth.user.id) };
    },
  });

  app.post('/api/rooms/:roomId/invites', {
    preHandler: [sessionAuth.requireAuth, sessionAuth.requireCsrf],
    handler: async (request, reply) => {
      const { roomId } = parseOrThrow(roomParams, request.params);
      const input = parseOrThrow(createInviteSchema, request.body ?? {});
      await limit(`invite:${request.auth.user.id}`, { limit: 20, windowSeconds: 3_600 });
      const result = await roomsService.createInvite(
        roomId,
        request.auth.user.id,
        input.expiresInMinutes,
      );
      reply.code(201);
      return result;
    },
  });

  app.get('/api/invites/:token', {
    preHandler: [sessionAuth.requireAuth],
    handler: async (request) => {
      const { token } = parseOrThrow(inviteParams, request.params);
      return { invite: await roomsService.inviteInfo(token) };
    },
  });

  app.post('/api/invites/:token/accept', {
    preHandler: [sessionAuth.requireAuth, sessionAuth.requireCsrf],
    handler: async (request) => {
      const { token } = parseOrThrow(inviteParams, request.params);
      const result = await roomsService.acceptInvite(token, request.auth.user.id);
      if (result.changed) {
        await gateway.publishMembershipChanged(result.roomId, {
          roomId: result.roomId,
          userId: request.auth.user.id,
          role: 'member',
          action: 'joined',
          actorId: request.auth.user.id,
        });
      }
      return { room: result.room };
    },
  });
}
