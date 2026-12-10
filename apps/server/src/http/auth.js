import { loginSchema, signupSchema, updateProfileSchema } from '@murmur/shared';
import { errors } from '../lib/errors.js';
import { parseOrThrow } from '../lib/validate.js';

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{
 *   authService: import('../modules/auth/service.js').AuthService,
 *   sessionAuth: import('../lib/session-auth.js').SessionAuth,
 *   authLimiter: ReturnType<typeof import('../redis/index.js').createRateLimiter>,
 *   gateway: import('../modules/realtime/gateway.js').RealtimeGateway,
 * }} options
 */
export async function registerAuthRoutes(app, options) {
  const { authService, sessionAuth, authLimiter, gateway } = options;

  /**
   * @param {string} key
   * @param {{ limit: number, windowSeconds: number }} policy
   */
  async function limitAuth(key, policy) {
    const result = await authLimiter.consume(key, policy.limit, policy.windowSeconds);
    if (result.degraded) {
      throw errors.unavailable('Sign-in is temporarily unavailable. Try again shortly.');
    }
    if (!result.allowed) {
      throw errors.rateLimited('Too many attempts. Try again shortly.', result.resetMs);
    }
  }

  app.post('/api/auth/signup', {
    handler: async (request, reply) => {
      const input = parseOrThrow(signupSchema, request.body);
      await limitAuth(`signup:${request.ip}`, { limit: 5, windowSeconds: 3_600 });
      const { user, session } = await authService.signup(input, request.headers['user-agent'] ?? null);
      sessionAuth.setSessionCookie(reply, session.token, session.expiresAt);
      reply.code(201);
      request.log.info({ userId: user.id }, 'user signed up');
      return { user, csrfToken: session.csrfToken };
    },
  });

  app.post('/api/auth/login', {
    handler: async (request, reply) => {
      const input = parseOrThrow(loginSchema, request.body);
      await limitAuth(`login-ip:${request.ip}`, { limit: 10, windowSeconds: 60 });
      await limitAuth(`login-account:${input.email}`, { limit: 10, windowSeconds: 60 });
      const { user, session } = await authService.login(input, request.headers['user-agent'] ?? null);
      sessionAuth.setSessionCookie(reply, session.token, session.expiresAt);
      request.log.info({ userId: user.id }, 'user logged in');
      return { user, csrfToken: session.csrfToken };
    },
  });

  app.post('/api/auth/logout', {
    preHandler: [sessionAuth.requireAuth, sessionAuth.requireCsrf],
    handler: async (request, reply) => {
      await gateway.revokeSession(request.auth.user.id, request.auth.sessionId);
      await authService.logout(request.auth.token);
      sessionAuth.clearSessionCookie(reply);
      request.log.info({ userId: request.auth.user.id }, 'user logged out');
      return { ok: true };
    },
  });

  app.get('/api/auth/me', {
    preHandler: [sessionAuth.requireAuth],
    handler: async (request) => ({
      user: request.auth.user,
      csrfToken: request.auth.csrfToken,
      expiresAt: request.auth.expiresAt,
    }),
  });

  app.patch('/api/users/me', {
    preHandler: [sessionAuth.requireAuth, sessionAuth.requireCsrf],
    handler: async (request) => {
      const input = parseOrThrow(updateProfileSchema, request.body);
      const user = await authService.updateProfile(request.auth.user.id, input.displayName);
      gateway.updateIdentity(user.id, user.displayName, user.avatarInitials);
      return { user };
    },
  });

  return { limitAuth };
}
