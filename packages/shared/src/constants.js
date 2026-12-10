export const LIMITS = Object.freeze({
  messageLength: 4000,
  historyPageSize: 50,
  maxHistoryPageSize: 100,
  changesPageSize: 200,
  maxChangesPageSize: 500,
  searchResults: 20,
  socketFrameBytes: 64 * 1024,
  socketBufferBytes: 1024 * 1024,
  typingTtlMs: 6_000,
  heartbeatIntervalMs: 25_000,
  sessionTtlDays: 14,
  inviteDefaultMinutes: 1_440,
  inviteMaxMinutes: 10_080,
});

export const RATE_LIMITS = Object.freeze({
  login: { limit: 10, windowSeconds: 60 },
  signup: { limit: 5, windowSeconds: 3_600 },
  invite: { limit: 20, windowSeconds: 3_600 },
  search: { limit: 30, windowSeconds: 60 },
  socketConnect: { limit: 20, windowSeconds: 60 },
  messageSend: { limit: 30, windowSeconds: 10 },
  typing: { limit: 60, windowSeconds: 60 },
  read: { limit: 120, windowSeconds: 60 },
});

export const ROLE_RANK = Object.freeze({ member: 0, moderator: 1, owner: 2 });

/** @param {string} userId @param {string} displayName */
export function avatarInitials(userId, displayName) {
  const words = displayName.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${Array.from(words[0])[0] ?? ''}${Array.from(words[1])[0] ?? ''}`.toUpperCase();
  }
  const single = Array.from(displayName.trim()).slice(0, 2).join('');
  return (single || userId.slice(0, 2)).toUpperCase();
}

/**
 * Safe link detection for plain-text message rendering.
 * Returns segments so the UI can render text and http(s) links without HTML.
 * @param {string} body
 * @returns {Array<{ type: 'text' | 'link', value: string }>}
 */
export function linkifySegments(body) {
  /** @type {Array<{ type: 'text' | 'link', value: string }>} */
  const segments = [];
  const pattern = /(https?:\/\/[^\s<>"'`]+)/gi;
  let lastIndex = 0;
  for (const match of body.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > lastIndex) segments.push({ type: 'text', value: body.slice(lastIndex, index) });
    let url = match[0];
    let trailing = '';
    while (/[.,!?;:)\]]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    segments.push({ type: 'link', value: url });
    if (trailing) segments.push({ type: 'text', value: trailing });
    lastIndex = index + match[0].length;
  }
  if (lastIndex < body.length) segments.push({ type: 'text', value: body.slice(lastIndex) });
  return segments.length > 0 ? segments : [{ type: 'text', value: body }];
}
