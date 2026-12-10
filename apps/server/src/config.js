import { z } from 'zod';

const booleanFromEnv = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((value) => value === 'true' || value === '1');

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  DATABASE_URL: z
    .string()
    .url()
    .default('postgres://murmur:murmur@localhost:5432/murmur'),
  DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(20),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  PUBLIC_ORIGIN: z.string().default('http://localhost:5173,http://localhost:8080'),
  SESSION_COOKIE_NAME: z.string().default('murmur_session'),
  COOKIE_SECURE: booleanFromEnv,
  TRUST_PROXY: booleanFromEnv,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  INSTANCE_ID: z.string().default(process.env.HOSTNAME ?? 'murmur-1'),
  SERVE_WEB: booleanFromEnv,
  WEB_DIST: z.string().default('../web/dist'),
  SHUTDOWN_GRACE_MS: z.coerce.number().int().min(1_000).max(60_000).default(10_000),
  DB_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(30_000).default(5_000),
  REDIS_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(3_000),
});

/** @typedef {import('zod').infer<typeof configSchema>} Config */

/**
 * Load and validate environment configuration.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Config & { allowedOrigins: string[] }}
 */
export function loadConfig(env = process.env) {
  const parsed = configSchema.parse(env);
  const allowedOrigins = parsed.PUBLIC_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return { ...parsed, allowedOrigins };
}
