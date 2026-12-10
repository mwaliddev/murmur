import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { LIMITS, avatarInitials } from '@murmur/shared';
import { errors } from '../../lib/errors.js';
import { hashPassword, verifyPassword } from './password.js';

/** @param {string} token */
export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

/** @param {number} value */
function randomToken(value) {
  return randomBytes(value).toString('base64url');
}

/**
 * Constant-time string comparison; falls back to false on malformed input.
 * @param {string} a
 * @param {string} b
 */
export function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** @param {Record<string, any>} row */
export function publicUser(row) {
  return {
    id: row.user_id ?? row.id,
    email: row.email,
    displayName: row.display_name,
    avatarInitials: row.avatar_initials,
    createdAt: row.created_at,
  };
}

/**
 * @param {{ repository: import('./repository.js').AuthRepository, sessionTtlDays?: number }} options
 */
export function createAuthService({ repository, sessionTtlDays = LIMITS.sessionTtlDays }) {
  /**
   * @param {{ email: string, password: string, displayName: string }} input
   * @param {string | null} userAgent
   */
  async function signup(input, userAgent) {
    const existing = await repository.findUserByEmail(input.email);
    if (existing.rowCount > 0) {
      throw errors.conflict('An account with that email already exists.');
    }
    const passwordHash = await hashPassword(input.password);
    const initials = avatarInitials('', input.displayName);
    let user;
    try {
      const result = await repository.insertUser({
        email: input.email,
        passwordHash,
        displayName: input.displayName,
        avatarInitials: initials,
      });
      user = result.rows[0];
    } catch (error) {
      if (/** @type {{ code?: string }} */ (error).code === '23505') {
        throw errors.conflict('An account with that email already exists.');
      }
      throw error;
    }
    const session = await createSession(user.id, userAgent);
    return { user: publicUser(user), session };
  }

  /**
   * @param {{ email: string, password: string }} input
   * @param {string | null} userAgent
   */
  async function login(input, userAgent) {
    const result = await repository.findUserByEmail(input.email);
    const row = result.rows[0];
    // Always run a verification to reduce account-enumeration timing signals.
    const dummy =
      '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$RdescudvJCsgt3ub+b+dWRWJTmaaJObG';
    const valid = row ? await verifyPassword(row.password_hash, input.password) : await verifyPassword(dummy, input.password);
    if (!row || !valid) throw errors.unauthenticated('Email or password is incorrect.');
    const session = await createSession(row.id, userAgent);
    return { user: publicUser(row), session };
  }

  /**
   * @param {string} userId
   * @param {string | null} userAgent
   */
  async function createSession(userId, userAgent) {
    const token = randomToken(32);
    const csrfToken = randomToken(24);
    const expiresAt = new Date(Date.now() + sessionTtlDays * 86_400_000);
    await repository.insertSession({
      userId,
      tokenHash: hashToken(token),
      csrfToken,
      userAgent: userAgent?.slice(0, 500) ?? null,
      expiresAt,
    });
    return { token, csrfToken, expiresAt };
  }

  /**
   * @param {string} token
   */
  async function authenticate(token) {
    if (!token) throw errors.unauthenticated();
    const result = await repository.findSession(hashToken(token));
    const row = result.rows[0];
    if (!row) throw errors.unauthenticated('Your session expired. Sign in again.');
    void repository.touchSession(row.session_id).catch(() => {});
    return {
      sessionId: row.session_id,
      csrfToken: row.csrf_token,
      expiresAt: row.expires_at,
      user: publicUser(row),
    };
  }

  /** @param {string} token */
  async function logout(token) {
    if (!token) return;
    await repository.deleteSession(hashToken(token));
  }

  /** @param {string} userId @param {string} displayName */
  async function updateProfile(userId, displayName) {
    const initials = avatarInitials(userId, displayName);
    const result = await repository.updateProfile(userId, displayName, initials);
    if (!result.rows[0]) throw errors.notFound('Account not found.');
    return publicUser(result.rows[0]);
  }

  /** @param {string} csrfToken @param {string} candidate */
  function verifyCsrf(csrfToken, candidate) {
    if (!candidate || !safeEqual(csrfToken, candidate)) throw errors.csrf();
    return true;
  }

  return {
    signup,
    login,
    createSession,
    authenticate,
    logout,
    updateProfile,
    verifyCsrf,
  };
}

/** @typedef {ReturnType<typeof createAuthService>} AuthService */
