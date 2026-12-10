/** @param {import('../../db/pool.js').Database} db */
export function createRoomsRepository(db) {
  return {
    /**
     * @param {{ name: string, description: string, visibility: string, colorKey: string, ownerId: string }} input
     */
    async create(input) {
      return db.transaction(async (client) => {
        const room = await client.query(
          `INSERT INTO rooms (name, description, visibility, color_key, owner_id)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *`,
          [input.name, input.description, input.visibility, input.colorKey, input.ownerId],
        );
        await client.query(
          `INSERT INTO memberships (room_id, user_id, role) VALUES ($1, $2, 'owner')`,
          [room.rows[0].id, input.ownerId],
        );
        return room.rows[0];
      });
    },
    /** @param {string} roomId */
    findById(roomId) {
      return db.query('SELECT * FROM rooms WHERE id = $1', [roomId]);
    },
    /** @param {string} userId */
    listVisible(userId) {
      return db.query(
        `SELECT r.*, m.role, m.last_read_seq, (m.user_id IS NOT NULL) AS joined,
                (SELECT count(*)::int FROM memberships mm WHERE mm.room_id = r.id) AS member_count,
                (SELECT count(*)::int
                   FROM messages msg
                   WHERE msg.room_id = r.id
                     AND msg.seq > COALESCE(m.last_read_seq, 0)
                     AND msg.deleted_at IS NULL
                     AND msg.sender_id <> $1) AS unread_count
         FROM rooms r
         LEFT JOIN memberships m ON m.room_id = r.id AND m.user_id = $1
         WHERE r.visibility = 'public' OR m.user_id IS NOT NULL
         ORDER BY COALESCE(r.last_message_at, r.created_at) DESC
         LIMIT 200`,
        [userId],
      );
    },
    /** @param {string} roomId @param {string} userId */
    membership(roomId, userId) {
      return db.query('SELECT * FROM memberships WHERE room_id = $1 AND user_id = $2', [roomId, userId]);
    },
    /** @param {string} roomId @param {string} userId */
    membershipWithRoom(roomId, userId) {
      return db.query(
        `SELECT r.*, m.role, m.last_read_seq
         FROM memberships m JOIN rooms r ON r.id = m.room_id
         WHERE m.room_id = $1 AND m.user_id = $2`,
        [roomId, userId],
      );
    },
    /** @param {string} roomId */
    members(roomId) {
      return db.query(
        `SELECT m.role, m.joined_at, m.last_read_seq,
                u.id, u.display_name, u.avatar_initials, u.created_at
         FROM memberships m JOIN users u ON u.id = m.user_id
         WHERE m.room_id = $1
         ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END,
                  lower(u.display_name)`,
        [roomId],
      );
    },
    /** @param {string} roomId @param {string} userId @param {string} [role] */
    addMember(roomId, userId, role = 'member') {
      return db.query(
        `INSERT INTO memberships (room_id, user_id, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (room_id, user_id) DO NOTHING
         RETURNING *`,
        [roomId, userId, role],
      );
    },
    /** @param {string} roomId @param {string} userId */
    removeMember(roomId, userId) {
      return db.query('DELETE FROM memberships WHERE room_id = $1 AND user_id = $2 RETURNING *', [
        roomId,
        userId,
      ]);
    },
    /** @param {string} roomId @param {string} userId @param {string} role */
    setRole(roomId, userId, role) {
      return db.query(
        'UPDATE memberships SET role = $3 WHERE room_id = $1 AND user_id = $2 RETURNING *',
        [roomId, userId, role],
      );
    },
    /**
     * @param {string} roomId
     * @param {{ name?: string, description?: string, colorKey?: string }} changes
     */
    update(roomId, changes) {
      const sets = [];
      const values = [roomId];
      if (changes.name !== undefined) {
        values.push(changes.name);
        sets.push(`name = $${values.length}`);
      }
      if (changes.description !== undefined) {
        values.push(changes.description);
        sets.push(`description = $${values.length}`);
      }
      if (changes.colorKey !== undefined) {
        values.push(changes.colorKey);
        sets.push(`color_key = $${values.length}`);
      }
      sets.push('updated_at = now()');
      return db.query(`UPDATE rooms SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, values);
    },
    /** @param {string} roomId @param {string} userId @param {number} seq */
    updateRead(roomId, userId, seq) {
      return db.query(
        `UPDATE memberships SET last_read_seq = GREATEST(last_read_seq, LEAST($3, (SELECT last_seq FROM rooms WHERE id = $1)))
         WHERE room_id = $1 AND user_id = $2
         RETURNING last_read_seq`,
        [roomId, userId, seq],
      );
    },
    /**
     * @param {{ roomId: string, createdBy: string, tokenHash: string, expiresAt: Date, maxUses: number | null }} input
     */
    createInvite(input) {
      return db.query(
        `INSERT INTO invites (room_id, created_by, token_hash, expires_at, max_uses)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, room_id, expires_at, max_uses, used_count, created_at`,
        [input.roomId, input.createdBy, input.tokenHash, input.expiresAt, input.maxUses],
      );
    },
    /** @param {string} tokenHash */
    findInvite(tokenHash) {
      return db.query(
        `SELECT i.*, r.name AS room_name, r.visibility, r.color_key
         FROM invites i JOIN rooms r ON r.id = i.room_id
         WHERE i.token_hash = $1`,
        [tokenHash],
      );
    },
    /** @param {string} inviteId */
    consumeInvite(inviteId) {
      return db.query(
        `UPDATE invites SET used_count = used_count + 1
         WHERE id = $1 AND revoked_at IS NULL AND expires_at > now()
           AND (max_uses IS NULL OR used_count < max_uses)
         RETURNING *`,
        [inviteId],
      );
    },
    /**
     * Atomically validate and accept an invite, then ensure membership.
     * @param {string} tokenHash
     * @param {string} userId
     */
    acceptInvite(tokenHash, userId) {
      return db.transaction(async (client) => {
        const found = await client.query(
          `SELECT i.*, r.name AS room_name, r.visibility, r.color_key
           FROM invites i JOIN rooms r ON r.id = i.room_id
           WHERE i.token_hash = $1
           FOR UPDATE OF i`,
          [tokenHash],
        );
        const invite = found.rows[0];
        if (!invite) return { status: 'not_found' };
        if (invite.revoked_at) return { status: 'revoked' };
        if (new Date(invite.expires_at).getTime() <= Date.now()) return { status: 'expired' };
        if (invite.max_uses !== null && invite.used_count >= invite.max_uses) {
          return { status: 'exhausted' };
        }
        const existing = await client.query(
          'SELECT role FROM memberships WHERE room_id = $1 AND user_id = $2',
          [invite.room_id, userId],
        );
        if (existing.rowCount === 0) {
          await client.query(
            `INSERT INTO memberships (room_id, user_id, role) VALUES ($1, $2, 'member')`,
            [invite.room_id, userId],
          );
          await client.query('UPDATE invites SET used_count = used_count + 1 WHERE id = $1', [
            invite.id,
          ]);
        }
        return {
          status: 'accepted',
          roomId: invite.room_id,
          alreadyMember: existing.rowCount > 0,
        };
      });
    },
    /** @param {string} roomId */
    invites(roomId) {
      return db.query(
        `SELECT id, expires_at, max_uses, used_count, created_at
         FROM invites WHERE room_id = $1 AND revoked_at IS NULL AND expires_at > now()
         ORDER BY created_at DESC`,
        [roomId],
      );
    },
  };
}

/** @typedef {ReturnType<typeof createRoomsRepository>} RoomsRepository */
