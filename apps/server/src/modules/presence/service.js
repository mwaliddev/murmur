import { LIMITS } from '@murmur/shared';

const CONNECTION_TTL_SECONDS = 60;

/**
 * Presence is intentionally per-connection: a user is online while at least one
 * unexpired connection member exists. Crashed servers disappear when scores
 * expire; multiple tabs add multiple members.
 * @param {import('../../redis/index.js').RedisClients} redis
 */
export function createPresenceService(redis) {
  /** @param {string} roomId */
  const roomKey = (roomId) => `murmur:presence:room:${roomId}`;
  /** @param {string} roomId @param {string} userId @param {string} connectionId */
  const member = (roomId, userId, connectionId) => `${userId}:${connectionId}`;

  /**
   * @param {string} roomId @param {string} userId @param {string} connectionId
   * @param {number} [ttlSeconds]
   */
  async function add(roomId, userId, connectionId, ttlSeconds = CONNECTION_TTL_SECONDS) {
    const key = roomKey(roomId);
    const score = Date.now() + ttlSeconds * 1000;
    await redis.command
      .multi()
      .zadd(key, score, member(roomId, userId, connectionId))
      .expire(key, ttlSeconds + 30)
      .exec();
  }

  /** @param {string} roomId @param {string} userId @param {string} connectionId */
  async function remove(roomId, userId, connectionId) {
    await redis.command.zrem(roomKey(roomId), member(roomId, userId, connectionId));
  }

  /** @param {string} roomId @param {string} userId @param {string} connectionId */
  async function refresh(roomId, userId, connectionId) {
    const key = roomKey(roomId);
    await redis.command
      .multi()
      .zadd(key, Date.now() + CONNECTION_TTL_SECONDS * 1000, member(roomId, userId, connectionId))
      .expire(key, CONNECTION_TTL_SECONDS + 30)
      .exec();
  }

  /** @param {string} roomId */
  async function onlineUsers(roomId) {
    const key = roomKey(roomId);
    await redis.command.zremrangebyscore(key, '-inf', Date.now());
    const entries = await redis.command.zrangebyscore(key, Date.now(), '+inf');
    return [...new Set(entries.map((entry) => entry.split(':')[0]))];
  }

  /** @param {string} roomId */
  async function onlineCount(roomId) {
    return (await onlineUsers(roomId)).length;
  }

  /**
   * Counts distinct online users for many rooms in one pipeline.
   * @param {string[]} roomIds
   * @returns {Promise<Record<string, number>>}
   */
  async function onlineCounts(roomIds) {
    if (roomIds.length === 0) return {};
    const now = Date.now();
    const pipeline = redis.command.pipeline();
    for (const roomId of roomIds) {
      pipeline.zremrangebyscore(roomKey(roomId), '-inf', now);
      pipeline.zrangebyscore(roomKey(roomId), now, '+inf');
    }
    const results = await pipeline.exec();
    /** @type {Record<string, number>} */
    const counts = {};
    if (!results) return counts;
    roomIds.forEach((roomId, index) => {
      const entry = results[index * 2 + 1];
      const values = Array.isArray(entry?.[1]) ? /** @type {string[]} */ (entry[1]) : [];
      counts[roomId] = new Set(values.map((value) => value.split(':')[0])).size;
    });
    return counts;
  }

  /**
   * Distinguishes reconnects from genuinely new sessions using a short Redis
   * marker. Returns true when a marker already existed.
   * @param {string} userId
   */
  async function markConnection(userId) {
    const result = await redis.command.set(`murmur:seen:user:${userId}`, '1', 'EX', 30, 'NX');
    return result === null;
  }

  async function healthy() {
    return redis.healthy();
  }

  return {
    add,
    remove,
    refresh,
    onlineUsers,
    onlineCount,
    onlineCounts,
    markConnection,
    ttlMs: CONNECTION_TTL_SECONDS * 1000,
    typingTtlMs: LIMITS.typingTtlMs,
    healthy,
  };
}

/** @typedef {ReturnType<typeof createPresenceService>} PresenceService */
