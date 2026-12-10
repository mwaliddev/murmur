import type { AuthService } from './modules/auth/service.js';
import type { Config } from './config.js';
import type { Database } from './db/pool.js';
import type { RedisClients } from './redis/index.js';
import type { RealtimeGateway } from './modules/realtime/gateway.js';

declare module 'fastify' {
  interface FastifyRequest {
    auth: Awaited<ReturnType<AuthService['authenticate']>> & { token: string };
  }

  interface FastifyInstance {
    db: Database;
    redis: RedisClients;
    gateway: RealtimeGateway;
    config: Config;
  }
}
