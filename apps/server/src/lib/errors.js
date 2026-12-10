export class AppError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} statusCode
   * @param {{ retryable?: boolean, details?: unknown }} [options]
   */
  constructor(code, message, statusCode, options = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.retryable = options.retryable ?? false;
    this.details = options.details;
  }
}

export const errors = {
  /** @param {string} [message] */
  unauthenticated: (message = 'Sign in to continue.') =>
    new AppError('UNAUTHENTICATED', message, 401),
  /** @param {string} [message] */
  forbidden: (message = 'You do not have permission to do that.') =>
    new AppError('FORBIDDEN', message, 403),
  /** @param {string} [message] */
  notFound: (message = 'Not found.') => new AppError('NOT_FOUND', message, 404),
  /** @param {string} message */
  conflict: (message) => new AppError('CONFLICT', message, 409),
  /** @param {string} message @param {unknown} [details] */
  validation: (message, details) =>
    new AppError('VALIDATION', message, 400, { details }),
  /** @param {string} [message] @param {number} [resetMs] */
  rateLimited: (message = 'Too many requests. Try again shortly.', resetMs) =>
    new AppError('RATE_LIMITED', message, 429, { retryable: true, details: { resetMs } }),
  /** @param {string} [message] */
  unavailable: (message = 'Service temporarily unavailable. Try again.') =>
    new AppError('UNAVAILABLE', message, 503, { retryable: true }),
  /** @param {string} [message] */
  csrf: (message = 'Your security token expired. Refresh and try again.') =>
    new AppError('CSRF_FAILED', message, 403),
};

/**
 * Convert unknown errors into a safe HTTP response body. Internal messages are
 * never exposed.
 * @param {unknown} error
 */
export function toHttpError(error) {
  if (error instanceof AppError) {
    return {
      statusCode: error.statusCode,
      body: {
        error: {
          code: error.code,
          message: error.message,
          retryable: error.retryable,
          ...(error.details ? { details: error.details } : {}),
        },
      },
    };
  }
  const candidate = /** @type {{ statusCode?: number, code?: string, validation?: unknown, message?: string }} */ (
    error
  );
  if (candidate?.code === '23505') {
    return {
      statusCode: 409,
      body: { error: { code: 'CONFLICT', message: 'That already exists.', retryable: false } },
    };
  }
  if (candidate?.code === '23503' || candidate?.code === '23514') {
    return {
      statusCode: 400,
      body: { error: { code: 'VALIDATION', message: 'The request could not be accepted.', retryable: false } },
    };
  }
  if (candidate?.validation) {
    return {
      statusCode: 400,
      body: {
        error: {
          code: 'VALIDATION',
          message: 'Check the highlighted fields.',
          retryable: false,
          details: candidate.validation,
        },
      },
    };
  }
  if (candidate?.statusCode === 413) {
    return {
      statusCode: 413,
      body: { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.', retryable: false } },
    };
  }
  return {
    statusCode: 500,
    body: { error: { code: 'INTERNAL', message: 'Something went wrong on our side.', retryable: true } },
  };
}
