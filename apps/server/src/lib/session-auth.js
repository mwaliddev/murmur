import { errors } from './errors.js';

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{
 *   authService: import('../modules/auth/service.js').AuthService,
 *   cookieName: string,
 *   secure: boolean,
 * }} options
 */
export function registerSessionAuth(app, options) {
  const { authService, cookieName, secure } = options;

  app.decorateRequest('auth', null);

  /** @param {import('fastify').FastifyReply} reply @param {string} token @param {Date} expiresAt */
  function setSessionCookie(reply, token, expiresAt) {
    reply.setCookie(cookieName, token, {
      path: '/',
      httpOnly: true,
      secure,
      sameSite: 'lax',
      expires: expiresAt,
    });
  }

  /** @param {import('fastify').FastifyReply} reply */
  function clearSessionCookie(reply) {
    reply.clearCookie(cookieName, { path: '/', httpOnly: true, secure, sameSite: 'lax' });
  }

  /** @type {import('fastify').preHandlerHookHandler} */
  async function requireAuth(request) {
    const token = request.cookies[cookieName];
    if (!token) throw errors.unauthenticated();
    const auth = await authService.authenticate(token);
    request.auth = { ...auth, token };
  }

  /** @type {import('fastify').preHandlerHookHandler} */
  async function requireCsrf(request) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
    if (!request.auth) throw errors.unauthenticated();
    const candidate = request.headers['x-csrf-token'];
    if (typeof candidate !== 'string') throw errors.csrf();
    authService.verifyCsrf(request.auth.csrfToken, candidate);
  }

  return { setSessionCookie, clearSessionCookie, requireAuth, requireCsrf };
}

/** @typedef {ReturnType<typeof registerSessionAuth>} SessionAuth */
