/** @param {import('../../db/pool.js').Database} db */
export function createMessagesRepository(db) {
  const SELECT = `
    SELECT m.id, m.room_id, m.seq, m.sender_id, m.client_message_id, m.body,
           m.revision, m.created_at, m.edited_at, m.deleted_at,
           u.display_name AS sender_display_name, u.avatar_initials AS sender_avatar_initials
    FROM messages m JOIN users u ON u.id = m.sender_id
  `;

  return {
    /** @param {string} roomId @param {import('pg').PoolClient} client */
    async lockRoom(roomId, client) {
      return client.query(
        'SELECT id, revision, last_seq, visibility FROM rooms WHERE id = $1 FOR UPDATE',
        [roomId],
      );
    },
    /** @param {string} roomId @param {string} userId @param {import('pg').PoolClient} client */
    async lockMembership(roomId, userId, client) {
      return client.query(
        'SELECT role FROM memberships WHERE room_id = $1 AND user_id = $2 FOR SHARE',
        [roomId, userId],
      );
    },
    /** @param {string} senderId @param {string} clientMessageId @param {import('pg').PoolClient} client */
    async findByClientId(senderId, clientMessageId, client) {
      return client.query(`${SELECT} WHERE m.sender_id = $1 AND m.client_message_id = $2`, [
        senderId,
        clientMessageId,
      ]);
    },
    /**
     * @param {{ roomId: string, senderId: string, clientMessageId: string, body: string, seq: number, revision: number }} input
     * @param {import('pg').PoolClient} client
     */
    async insert(input, client) {
      return client.query(
        `INSERT INTO messages (room_id, seq, sender_id, client_message_id, body, revision)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [input.roomId, input.seq, input.senderId, input.clientMessageId, input.body, input.revision],
      );
    },
    /** @param {string} roomId @param {import('pg').PoolClient} client */
    async advanceForCreate(roomId, client) {
      return client.query(
        `UPDATE rooms
         SET revision = revision + 1, last_seq = last_seq + 1,
             last_message_at = now(), updated_at = now()
         WHERE id = $1
         RETURNING revision, last_seq`,
        [roomId],
      );
    },
    /** @param {string} roomId @param {import('pg').PoolClient} client */
    async advanceForChange(roomId, client) {
      return client.query(
        `UPDATE rooms SET revision = revision + 1, updated_at = now()
         WHERE id = $1
         RETURNING revision, last_seq`,
        [roomId],
      );
    },
    /** @param {string} messageId @param {import('pg').PoolClient} client */
    async findByIdForUpdate(messageId, client) {
      return client.query(`${SELECT} WHERE m.id = $1 FOR UPDATE OF m`, [messageId]);
    },
    /**
     * @param {string} messageId @param {string} body @param {number} revision @param {import('pg').PoolClient} client
     */
    async edit(messageId, body, revision, client) {
      return client.query(
        `UPDATE messages SET body = $2, revision = $3, edited_at = now() WHERE id = $1`,
        [messageId, body, revision],
      );
    },
    /**
     * @param {string} messageId @param {number} revision @param {import('pg').PoolClient} client
     */
    async remove(messageId, revision, client) {
      return client.query(
        `UPDATE messages SET body = '', revision = $2, deleted_at = now() WHERE id = $1`,
        [messageId, revision],
      );
    },
    /** @param {string} messageId @param {import('pg').PoolClient | import('../../db/pool.js').Database} [runner] */
    async findById(messageId, runner = db) {
      return runner.query(`${SELECT} WHERE m.id = $1`, [messageId]);
    },
    /**
     * @param {string} roomId
     * @param {number | undefined} before
     * @param {number} limit
     */
    async history(roomId, before, limit) {
      /** @type {Array<string | number>} */
      const values = [roomId];
      let cursor = '';
      if (before !== undefined) {
        values.push(before);
        cursor = `AND m.seq < $${values.length}`;
      }
      values.push(limit + 1);
      return db.query(
        `${SELECT} WHERE m.room_id = $1 ${cursor}
         ORDER BY m.seq DESC LIMIT $${values.length}`,
        values,
      );
    },
    /**
     * @param {string} roomId
     * @param {number} afterRevision
     * @param {number} limit
     */
    async changes(roomId, afterRevision, limit) {
      return db.query(
        `${SELECT} WHERE m.room_id = $1 AND m.revision > $2
         ORDER BY m.revision ASC LIMIT $3`,
        [roomId, afterRevision, limit + 1],
      );
    },
    /** @param {string} roomId */
    async roomRevision(roomId) {
      return db.query('SELECT revision FROM rooms WHERE id = $1', [roomId]);
    },
    /** @param {string} roomId @param {string} query @param {number} limit */
    async search(roomId, query, limit) {
      return db.query(
        `${SELECT}
         WHERE m.room_id = $1
           AND m.deleted_at IS NULL
           AND m.search_vector @@ websearch_to_tsquery('simple', $2)
         ORDER BY ts_rank(m.search_vector, websearch_to_tsquery('simple', $2)) DESC,
                  m.created_at DESC
         LIMIT $3`,
        [roomId, query, limit],
      );
    },
  };
}

/** @typedef {ReturnType<typeof createMessagesRepository>} MessagesRepository */
