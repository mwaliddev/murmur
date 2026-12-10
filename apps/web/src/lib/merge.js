/**
 * Pure message-merging helpers. This module is deliberately transport-free so
 * ordering and idempotency can be unit-tested without a browser or socket.
 * @typedef {object} Message
 * @property {string} id
 * @property {string} roomId
 * @property {number} seq
 * @property {{ id: string, displayName: string, avatarInitials: string }} sender
 * @property {string | null} clientMessageId
 * @property {string} body
 * @property {string} createdAt
 * @property {string | null} editedAt
 * @property {string | null} deletedAt
 * @property {number} revision
 */

/** @param {Message[]} messages */
export function sortMessages(messages) {
  return [...messages].sort((a, b) => a.seq - b.seq || a.createdAt.localeCompare(b.createdAt));
}

/**
 * Idempotent upsert keyed by message id. A newer revision of the same message
 * replaces the older one; stale events are ignored.
 * @param {Message[]} messages
 * @param {Message} incoming
 * @returns {Message[]}
 */
export function upsertMessage(messages, incoming) {
  const index = messages.findIndex((message) => message.id === incoming.id);
  if (index === -1) return sortMessages([...messages, incoming]);
  if (messages[index].revision > incoming.revision) return messages;
  const next = [...messages];
  next[index] = incoming;
  return sortMessages(next);
}

/**
 * Merge a catch-up batch without duplicates. A server response can overlap with
 * live events that arrived while the request was in flight.
 * @param {Message[]} existing
 * @param {Message[]} incoming
 */
export function mergeMessages(existing, incoming) {
  let merged = existing;
  for (const message of incoming) merged = upsertMessage(merged, message);
  return merged;
}

/**
 * @param {{ messages: Message[], revision: number, lastSeq: number }} room
 * @param {Message} message
 * @param {number} revision
 */
export function applyMessageEvent(room, message, revision) {
  // If revisions jumped, keep the local cursor put. The caller triggers a
  // catch-up; advancing now would make `/changes` skip the missing events.
  const nextRevision =
    revision > room.revision + 1
      ? room.revision
      : Math.max(room.revision, revision);
  return {
    ...room,
    messages: upsertMessage(room.messages, message),
    revision: nextRevision,
    lastSeq: Math.max(room.lastSeq, message.seq),
  };
}

/**
 * Merge a `/changes` response. Tombstones are regular rows, so deletes flow
 * through the same path as creates and edits.
 * @param {{ messages: Message[], revision: number, lastSeq: number }} room
 * @param {Message[]} messages
 * @param {number} cursor
 */
export function mergeChanges(room, messages, cursor) {
  const merged = mergeMessages(room.messages, messages);
  const lastSeq = messages.reduce((max, message) => Math.max(max, message.seq), room.lastSeq);
  return {
    ...room,
    messages: merged,
    revision: Math.max(room.revision, cursor),
    lastSeq,
  };
}

/**
 * Convert a queued/optimistic outbox item into a renderable message.
 * @param {{ clientMessageId: string, roomId: string, body: string, createdAt: string, status: string, userId: string, displayName: string, avatarInitials: string }} item
 * @param {number} index
 * @returns {Message & { pending: true, status: string, tempId: string }}
 */
export function pendingMessage(item, index) {
  return {
    id: `pending:${item.clientMessageId}`,
    tempId: `pending:${item.clientMessageId}`,
    roomId: item.roomId,
    seq: Number.MAX_SAFE_INTEGER - 10_000 + index,
    sender: {
      id: item.userId,
      displayName: item.displayName,
      avatarInitials: item.avatarInitials,
    },
    clientMessageId: item.clientMessageId,
    body: item.body,
    createdAt: item.createdAt,
    editedAt: null,
    deletedAt: null,
    revision: 0,
    pending: true,
    status: item.status,
  };
}

/**
 * Detect a revision gap. A gap means live pub/sub lost one or more events and
 * the client must fetch `/changes` from its last applied revision.
 * @param {number} currentRevision
 * @param {number} incomingRevision
 */
export function hasRevisionGap(currentRevision, incomingRevision) {
  return incomingRevision > currentRevision + 1;
}
