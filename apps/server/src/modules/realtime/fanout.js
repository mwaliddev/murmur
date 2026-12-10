import { metrics } from '../../observability/metrics.js';

/**
 * Fan-out is explicitly lossy: Redis carries live events, PostgreSQL is the
 * source of truth and revision catch-up repairs anything missed.
 * @param {{
 *   redis: import('../../redis/index.js').RedisClients,
 *   instanceId: string,
 *   onRoomEvent: (roomId: string, event: { type: string, payload: Record<string, unknown> }, excludeConnectionId?: string) => void,
 *   onUserEvent: (userId: string, event: { type: string, payload: Record<string, unknown> }) => void,
 *   onRedisResync: () => void,
 * }} options
 */
export function createFanout(options) {
  const { redis, instanceId, onRoomEvent, onUserEvent, onRedisResync } = options;
  const patterns = ['murmur:room:*', 'murmur:user:*'];
  let disconnected = false;
  let started = false;

  function handleMessage(/** @type {string} */ channel, /** @type {string} */ raw) {
    let envelope;
    try {
      envelope = JSON.parse(raw);
    } catch {
      metrics.errors.inc({ subsystem: 'fanout_parse' });
      return;
    }
    if (!envelope || envelope.source === instanceId) return;
    if (channel.startsWith('murmur:room:')) {
      onRoomEvent(channel.slice('murmur:room:'.length), envelope.event, envelope.excludeConnectionId);
    } else if (channel.startsWith('murmur:user:')) {
      onUserEvent(channel.slice('murmur:user:'.length), envelope.event);
    }
  }

  async function start() {
    if (started) return;
    started = true;
    redis.subscriber.on('close', () => {
      disconnected = true;
    });
    redis.subscriber.on('ready', () => {
      if (disconnected) {
        disconnected = false;
        console.warn(JSON.stringify({ level: 'warn', msg: 'redis_resubscribed', action: 'resync_clients' }));
        onRedisResync();
      }
    });
    redis.subscriber.on('pmessage', (/** @type {string} */ _pattern, /** @type {string} */ channel, /** @type {string} */ message) => {
      handleMessage(channel, message);
    });
    await redis.subscriber.psubscribe(...patterns);
  }

  /**
   * @param {string} roomId
   * @param {{ type: string, payload: Record<string, unknown> }} event
   * @param {{ excludeConnectionId?: string }} [options]
   */
  async function publishRoom(roomId, event, options = {}) {
    onRoomEvent(roomId, event, options.excludeConnectionId);
    const envelope = {
      source: instanceId,
      event,
      excludeConnectionId: options.excludeConnectionId,
    };
    try {
      await redis.publisher.publish(`murmur:room:${roomId}`, JSON.stringify(envelope));
    } catch (error) {
      metrics.publishFailures.inc();
      metrics.errors.inc({ subsystem: 'fanout_publish' });
      console.error(JSON.stringify({
        level: 'error',
        msg: 'redis_publish_failed',
        roomId,
        event: event.type,
        error: /** @type {Error} */ (error).message,
      }));
    }
  }

  /**
   * @param {string} userId
   * @param {{ type: string, payload: Record<string, unknown> }} event
   */
  async function publishUser(userId, event) {
    onUserEvent(userId, event);
    const envelope = { source: instanceId, event };
    try {
      await redis.publisher.publish(`murmur:user:${userId}`, JSON.stringify(envelope));
    } catch (error) {
      metrics.publishFailures.inc();
      metrics.errors.inc({ subsystem: 'fanout_publish' });
      console.error(JSON.stringify({
        level: 'error',
        msg: 'redis_user_publish_failed',
        userId,
        event: event.type,
        error: /** @type {Error} */ (error).message,
      }));
    }
  }

  async function close() {
    try {
      await redis.subscriber.punsubscribe(...patterns);
    } catch {
      // Shutdown proceeds; the process is exiting.
    }
  }

  return { start, publishRoom, publishUser, close };
}
