/** @param {import('../../db/pool.js').Database} db */
export function createAuthRepository(db) {
  return {
    /** @param {string} email */
    findUserByEmail(email) {
      return db.query(
        `SELECT id, email, password_hash, display_name, avatar_initials, created_at, updated_at
         FROM users WHERE lower(email) = lower($1)`,
        [email],
      );
    },
    /** @param {string} id */
    findUserById(id) {
      return db.query(
        `SELECT id, email, password_hash, display_name, avatar_initials, created_at, updated_at
         FROM users WHERE id = $1`,
        [id],
      );
    },
    /**
     * @param {{ email: string, passwordHash: string, displayName: string, avatarInitials: string }} input
     */
    insertUser(input) {
      return db.query(
        `INSERT INTO users (email, password_hash, display_name, avatar_initials)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, display_name, avatar_initials, created_at, updated_at`,
        [input.email, input.passwordHash, input.displayName, input.avatarInitials],
      );
    },
    /**
     * @param {{ userId: string, tokenHash: string, csrfToken: string, userAgent: string | null, expiresAt: Date }} input
     */
    insertSession(input) {
      return db.query(
        `INSERT INTO sessions (user_id, token_hash, csrf_token, user_agent, expires_at)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, expires_at`,
        [input.userId, input.tokenHash, input.csrfToken, input.userAgent, input.expiresAt],
      );
    },
    /** @param {string} tokenHash */
    findSession(tokenHash) {
      return db.query(
        `SELECT s.id AS session_id, s.csrf_token, s.expires_at, s.last_seen_at,
                u.id AS user_id, u.email, u.display_name, u.avatar_initials, u.created_at, u.updated_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`,
        [tokenHash],
      );
    },
    /** @param {string} sessionId */
    touchSession(sessionId) {
      return db.query(
        `UPDATE sessions SET last_seen_at = now()
         WHERE id = $1 AND last_seen_at < now() - interval '5 minutes'`,
        [sessionId],
      );
    },
    /** @param {string} tokenHash */
    deleteSession(tokenHash) {
      return db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    },
    /** @param {string} userId */
    deleteUserSessions(userId) {
      return db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
    },
    /** @param {string} userId @param {string} displayName @param {string} avatarInitials */
    updateProfile(userId, displayName, avatarInitials) {
      return db.query(
        `UPDATE users SET display_name = $2, avatar_initials = $3, updated_at = now()
         WHERE id = $1
         RETURNING id, email, display_name, avatar_initials, created_at, updated_at`,
        [userId, displayName, avatarInitials],
      );
    },
    deleteExpiredSessions() {
      return db.query("DELETE FROM sessions WHERE expires_at < now() - interval '1 day'");
    },
  };
}

/** @typedef {ReturnType<typeof createAuthRepository>} AuthRepository */
