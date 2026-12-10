import Redis from 'ioredis';
import { performance } from 'node:perf_hooks';
import { metrics } from '../observability/metrics.js';

/**
 * @param {import('../config.js').Config} config
 */
export function createRedis(config) {
  const options = {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    connectTimeout: config.REDIS_TIMEOUT_MS,
    retryStrategy(/** @type {number} */ times) {
      return Math.min(250 * 2 ** Math.min(times, 5), 5_000);
    },
    reconnectOnError(/** @type {Error} */ error) {
      return error.message.includes('READONLY');
    },
    lazyConnect: false,
  };
  const command = /** @type {import('ioredis').Redis} */ (new Redis(config.REDIS_URL, options));
  const publisher = /** @type {import('ioredis').Redis} */ (new Redis(config.REDIS_URL, options));
  const subscriber = /** @type {import('ioredis').Redis} */ (new Redis(config.REDIS_URL, options));

  /** @type {Array<[string, import('ioredis').Redis]>} */
  const connections = [
    ['command', command],
    ['publisher', publisher],
    ['subscriber', subscriber],
  ];
  for (const [name, connection] of connections) {
    connection.on('error', (error) => {
      metrics.errors.inc({ subsystem: `redis_${name}` });
      console.error(JSON.stringify({ level: 'error', msg: 'redis_error', connection: name, error: error.message }));
    });
    connection.on('ready', () => {
      metrics.redisUp.set(1);
      console.info(JSON.stringify({ level: 'info', msg: 'redis_ready', connection: name }));
    });
    connection.on('close', () => metrics.redisUp.set(0));
  }

  async function healthy() {
    const started = performance.now();
    try {
      const pong = await command.ping();
      metrics.redisUp.set(1);
      return { ok: pong === 'PONG', latencyMs: performance.now() - started };
    } catch (error) {
      metrics.redisUp.set(0);
      return { ok: false, latencyMs: performance.now() - started, error: /** @type {Error} */ (error).message };
    }
  }

  async function close() {
    // A dependency can be wedged during shutdown; never let it hold the
    // process past the grace period. `disconnect` is the final fallback.
    const settle = (operation) =>
      Promise.race([
        operation.catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 2_000)),
      ]);
    await Promise.allSettled([
      settle(command.quit()),
      settle(publisher.quit()),
      settle(subscriber.quit()),
    ]);
    command.disconnect();
    publisher.disconnect();
    subscriber.disconnect();
  }

  return { command, publisher, subscriber, healthy, close };
}

/** @typedef {ReturnType<typeof createRedis>} RedisClients */

const RATE_LIMIT_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return {current, ttl}
`;

/**
 * Fixed-window Redis limiter. Fixed windows are intentionally simple and
 * bounded; every sensitive endpoint also has account-level checks.
 * @param {RedisClients} redis
 * @param {{ failClosed?: boolean, logger?: Pick<Console, 'warn'> }} [options]
 */
export function createRateLimiter(redis, options = {}) {
  const failClosed = options.failClosed ?? false;
  const logger = options.logger ?? console;

  /**
   * @param {string} key
   * @param {number} limit
   * @param {number} windowSeconds
   * @returns {Promise<{ allowed: boolean, remaining: number, resetMs: number, degraded?: boolean }>}
   */
  async function consume(key, limit, windowSeconds) {
    try {
      const [count, ttl] = /** @type {[number, number]} */ (
        await redis.command.eval(RATE_LIMIT_SCRIPT, 1, `murmur:rl:${key}`, windowSeconds * 1000)
      );
      return {
        allowed: count <= limit,
        remaining: Math.max(0, limit - count),
        resetMs: ttl > 0 ? ttl : windowSeconds * 1000,
      };
    } catch (error) {
      metrics.errors.inc({ subsystem: 'rate_limit' });
      logger.warn(`rate limiter unavailable: ${/** @type {Error} */ (error).message}`);
      if (failClosed) {
        return { allowed: false, remaining: 0, resetMs: windowSeconds * 1000, degraded: true };
      }
      return { allowed: true, remaining: limit, resetMs: 0, degraded: true };
    }
  }

  return { consume };
}
