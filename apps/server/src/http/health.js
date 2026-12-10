import { metrics, registry } from '../observability/metrics.js';

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{
 *   db: import('../db/pool.js').Database,
 *   redis: import('../redis/index.js').RedisClients,
 *   gateway: import('../modules/realtime/gateway.js').RealtimeGateway,
 *   instanceId: string,
 * }} options
 */
export async function registerHealthRoutes(app, options) {
  const { db, redis, gateway, instanceId } = options;

  app.get('/health/live', async () => ({ status: 'ok', instance: instanceId }));

  app.get('/health/ready', async (_request, reply) => {
    const [postgres, redisHealth] = await Promise.all([db.healthy(), redis.healthy()]);
    metrics.postgresUp.set(postgres.ok ? 1 : 0);
    const ready = postgres.ok && redisHealth.ok;
    reply.code(ready ? 200 : 503);
    return {
      status: ready ? 'ready' : 'degraded',
      instance: instanceId,
      checks: {
        postgres: { ok: postgres.ok, latencyMs: Math.round(postgres.latencyMs) },
        redis: { ok: redisHealth.ok, latencyMs: Math.round(redisHealth.latencyMs) },
      },
      realtime: {
        connections: gateway.connectionCount,
        subscriptions: gateway.subscriptionCount,
      },
    };
  });

  app.get('/metrics', async (_request, reply) => {
    reply.header('Content-Type', registry.contentType);
    return registry.metrics();
  });
}
