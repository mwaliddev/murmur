/**
 * Persist unsent messages so a refresh does not discard user intent. Entries are
 * replayed in original order and are safe to retry because the server
 * deduplicates on (sender, clientMessageId).
 * @param {string} userId
 * @param {any[]} items
 */
export function saveOutbox(userId, items) {
  try {
    const value = items.map((item) => ({
      clientMessageId: item.clientMessageId,
      roomId: item.roomId,
      body: item.body,
      createdAt: item.createdAt,
      status: 'sending',
    }));
    localStorage.setItem(`murmur.outbox.v1.${userId}`, JSON.stringify(value));
  } catch {
    // Storage can be unavailable in private mode; the in-memory outbox still works.
  }
}

/**
 * @param {string} userId
 * @returns {any[]}
 */
export function loadOutbox(userId) {
  try {
    const raw = localStorage.getItem(`murmur.outbox.v1.${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) =>
        item &&
        typeof item.clientMessageId === 'string' &&
        typeof item.roomId === 'string' &&
        typeof item.body === 'string' &&
        typeof item.createdAt === 'string',
    );
  } catch {
    return [];
  }
}

/** @param {string} userId */
export function clearOutbox(userId) {
  try {
    localStorage.removeItem(`murmur.outbox.v1.${userId}`);
  } catch {
    // Ignore.
  }
}
