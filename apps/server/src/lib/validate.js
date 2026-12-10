import { errors } from './errors.js';

/**
 * @template T
 * @param {import('zod').ZodType<T>} schema
 * @param {unknown} input
 * @returns {T}
 */
export function parseOrThrow(schema, input) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw errors.validation('Check the highlighted fields.', {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}

/**
 * Render a 429 with a correct Retry-After header.
 * @param {import('fastify').FastifyReply} reply
 * @param {{ resetMs: number }} result
 */
export function setRateLimitHeaders(reply, result) {
  reply.header('Retry-After', Math.max(1, Math.ceil(result.resetMs / 1000)));
}
