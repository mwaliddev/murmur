/**
 * Small same-origin API client. The CSRF token is kept in memory and mirrored
 * to sessionStorage so a refresh does not force a sign-in.
 */
export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, status?: number, retryable?: boolean, details?: any }} [meta]
   */
  constructor(message, meta = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = meta.code ?? 'INTERNAL';
    this.status = meta.status ?? 0;
    this.retryable = meta.retryable ?? false;
    this.details = meta.details;
  }
}

let csrfToken = sessionStorage.getItem('murmur.csrf') ?? null;

/** @param {string | null} token */
export function setCsrfToken(token) {
  csrfToken = token;
  if (token) sessionStorage.setItem('murmur.csrf', token);
  else sessionStorage.removeItem('murmur.csrf');
}

/**
 * @param {string} path
 * @param {{ method?: string, body?: unknown, signal?: AbortSignal, timeoutMs?: number }} [options]
 */
export async function api(path, options = {}) {
  const method = options.method ?? 'GET';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);
  const signal = options.signal ?? controller.signal;
  try {
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(!['GET', 'HEAD'].includes(method) && csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal,
    });
    const contentType = response.headers.get('content-type') ?? '';
    const payload = contentType.includes('application/json') ? await response.json() : null;
    if (!response.ok) {
      const error = payload?.error ?? {};
      throw new ApiError(error.message ?? `Request failed (${response.status})`, {
        code: error.code,
        status: response.status,
        retryable: error.retryable,
        details: error.details,
      });
    }
    return payload;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (/** @type {Error} */ (error).name === 'AbortError') {
      throw new ApiError('The request timed out. Check your connection.', {
        code: 'TIMEOUT',
        retryable: true,
      });
    }
    throw new ApiError('Network unavailable. Check your connection.', {
      code: 'NETWORK',
      retryable: true,
    });
  } finally {
    clearTimeout(timeout);
  }
}

export const authApi = {
  me: () => api('/api/auth/me'),
  login: (/** @type {{ email: string, password: string }} */ input) =>
    api('/api/auth/login', { method: 'POST', body: input }),
  signup: (/** @type {{ email: string, password: string, displayName: string }} */ input) =>
    api('/api/auth/signup', { method: 'POST', body: input }),
  logout: () => api('/api/auth/logout', { method: 'POST' }),
  updateProfile: (/** @type {{ displayName: string }} */ input) =>
    api('/api/users/me', { method: 'PATCH', body: input }),
};

export const roomsApi = {
  list: () => api('/api/rooms'),
  get: (/** @type {string} */ roomId) => api(`/api/rooms/${roomId}`),
  create: (/** @type {any} */ input) => api('/api/rooms', { method: 'POST', body: input }),
  update: (/** @type {string} */ roomId, /** @type {any} */ input) =>
    api(`/api/rooms/${roomId}`, { method: 'PATCH', body: input }),
  members: (/** @type {string} */ roomId) => api(`/api/rooms/${roomId}/members`),
  join: (/** @type {string} */ roomId) => api(`/api/rooms/${roomId}/join`, { method: 'POST' }),
  leave: (/** @type {string} */ roomId) => api(`/api/rooms/${roomId}/leave`, { method: 'POST' }),
  removeMember: (/** @type {string} */ roomId, /** @type {string} */ userId) =>
    api(`/api/rooms/${roomId}/members/${userId}`, { method: 'DELETE', body: {} }),
  setRole: (/** @type {string} */ roomId, /** @type {string} */ userId, /** @type {string} */ role) =>
    api(`/api/rooms/${roomId}/members/${userId}`, { method: 'PATCH', body: { role } }),
  invite: (/** @type {string} */ roomId, /** @type {number} */ expiresInMinutes) =>
    api(`/api/rooms/${roomId}/invites`, {
      method: 'POST',
      body: { expiresInMinutes },
    }),
  inviteInfo: (/** @type {string} */ token) => api(`/api/invites/${token}`),
  acceptInvite: (/** @type {string} */ token) =>
    api(`/api/invites/${token}/accept`, { method: 'POST', body: {} }),
};

export const messagesApi = {
  history: (/** @type {string} */ roomId, /** @type {number | undefined} */ before, /** @type {number} */ limit = 50) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (before) params.set('before', String(before));
    return api(`/api/rooms/${roomId}/messages?${params}`);
  },
  changes: (/** @type {string} */ roomId, /** @type {number} */ afterRevision) =>
    api(`/api/rooms/${roomId}/changes?afterRevision=${afterRevision}&limit=500`),
  search: (/** @type {string} */ roomId, /** @type {string} */ query) =>
    api(`/api/rooms/${roomId}/search?q=${encodeURIComponent(query)}&limit=20`),
  read: (/** @type {string} */ roomId, /** @type {number} */ seq) =>
    api(`/api/rooms/${roomId}/read`, { method: 'POST', body: { seq } }),
};
