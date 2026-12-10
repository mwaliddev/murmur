import { messageBodySchema } from '@murmur/shared';
import { errors } from '../../lib/errors.js';
import { canDeleteMessage, canEditMessage } from '../permissions.js';

/**
 * @param {{
 *   db: import('../../db/pool.js').Database,
 *   repository: import('./repository.js').MessagesRepository,
 *   roomsRepository: import('../rooms/repository.js').RoomsRepository,
 * }} options
 */
export function createMessagesService({ db, repository, roomsRepository }) {
  /** @param {Record<string, any>} row */
  function serializeMessage(row) {
    const deleted = Boolean(row.deleted_at);
    return {
      id: row.id,
      roomId: row.room_id,
      seq: Number(row.seq),
      sender: {
        id: row.sender_id,
        displayName: row.sender_display_name,
        avatarInitials: row.sender_avatar_initials,
      },
      clientMessageId: row.client_message_id,
      body: deleted ? '' : row.body,
      createdAt: new Date(row.created_at).toISOString(),
      editedAt: row.edited_at ? new Date(row.edited_at).toISOString() : null,
      deletedAt: row.deleted_at ? new Date(row.deleted_at).toISOString() : null,
      revision: Number(row.revision),
    };
  }

  /** @param {string} roomId @param {string} userId */
  async function requireMember(roomId, userId) {
    const result = await roomsRepository.membership(roomId, userId);
    if (result.rowCount === 0) throw errors.forbidden('Join this room to continue.');
    return result.rows[0];
  }

  /**
   * Persist a message before it is acknowledged or broadcast. The room row lock
   * serializes seq/revision allocation; the unique (sender, clientMessageId)
   * constraint makes retries idempotent.
   * @param {{ roomId: string, userId: string, clientMessageId: string, body: string }} input
   */
  async function send(input) {
    const parsed = messageBodySchema.safeParse(input.body);
    if (!parsed.success) throw errors.validation('Message is invalid.', parsed.error.flatten());
    const body = parsed.data;
    return db.transaction(async (client) => {
      const room = await repository.lockRoom(input.roomId, client);
      if (room.rowCount === 0) throw errors.notFound('Room not found.');
      const membership = await repository.lockMembership(input.roomId, input.userId, client);
      if (membership.rowCount === 0) throw errors.forbidden('Join this room to send messages.');
      const existing = await repository.findByClientId(input.userId, input.clientMessageId, client);
      if (existing.rowCount > 0) {
        const row = existing.rows[0];
        if (row.room_id !== input.roomId) {
          throw errors.conflict('That client message ID was already used in another room.');
        }
        return {
          message: serializeMessage(row),
          revision: Number(row.revision),
          duplicate: true,
        };
      }
      const advanced = await repository.advanceForCreate(input.roomId, client);
      const revision = Number(advanced.rows[0].revision);
      const seq = Number(advanced.rows[0].last_seq);
      const inserted = await repository.insert(
        {
          roomId: input.roomId,
          senderId: input.userId,
          clientMessageId: input.clientMessageId,
          body,
          seq,
          revision,
        },
        client,
      );
      const full = await repository.findById(inserted.rows[0].id, client);
      return { message: serializeMessage(full.rows[0]), revision, duplicate: false };
    });
  }

  /**
   * @param {{ roomId: string, userId: string, messageId: string, body: string }} input
   */
  async function edit(input) {
    const parsed = messageBodySchema.safeParse(input.body);
    if (!parsed.success) throw errors.validation('Message is invalid.', parsed.error.flatten());
    return db.transaction(async (client) => {
      const room = await repository.lockRoom(input.roomId, client);
      if (room.rowCount === 0) throw errors.notFound('Room not found.');
      const membership = await repository.lockMembership(input.roomId, input.userId, client);
      if (membership.rowCount === 0) throw errors.forbidden('Join this room to edit messages.');
      const found = await repository.findByIdForUpdate(input.messageId, client);
      const row = found.rows[0];
      if (!row || row.room_id !== input.roomId) throw errors.notFound('Message not found.');
      if (row.deleted_at) throw errors.conflict('Deleted messages cannot be edited.');
      if (!canEditMessage(membership.rows[0].role, row.sender_id, input.userId)) {
        throw errors.forbidden('You can only edit your own messages.');
      }
      const advanced = await repository.advanceForChange(input.roomId, client);
      const revision = Number(advanced.rows[0].revision);
      await repository.edit(input.messageId, parsed.data, revision, client);
      const full = await repository.findById(input.messageId, client);
      return { message: serializeMessage(full.rows[0]), revision };
    });
  }

  /**
   * @param {{ roomId: string, userId: string, messageId: string }} input
   */
  async function remove(input) {
    return db.transaction(async (client) => {
      const room = await repository.lockRoom(input.roomId, client);
      if (room.rowCount === 0) throw errors.notFound('Room not found.');
      const membership = await repository.lockMembership(input.roomId, input.userId, client);
      if (membership.rowCount === 0) throw errors.forbidden('Join this room to delete messages.');
      const found = await repository.findByIdForUpdate(input.messageId, client);
      const row = found.rows[0];
      if (!row || row.room_id !== input.roomId) throw errors.notFound('Message not found.');
      if (row.deleted_at) {
        return { message: serializeMessage(row), revision: Number(row.revision), alreadyDeleted: true };
      }
      if (!canDeleteMessage(membership.rows[0].role, row.sender_id, input.userId)) {
        throw errors.forbidden('You cannot delete this message.');
      }
      const advanced = await repository.advanceForChange(input.roomId, client);
      const revision = Number(advanced.rows[0].revision);
      await repository.remove(input.messageId, revision, client);
      const full = await repository.findById(input.messageId, client);
      return { message: serializeMessage(full.rows[0]), revision };
    });
  }

  /**
   * @param {{ roomId: string, userId: string, before?: number, limit: number }} input
   */
  async function history(input) {
    await requireMember(input.roomId, input.userId);
    const result = await repository.history(input.roomId, input.before, input.limit);
    const hasMore = result.rows.length > input.limit;
    const rows = result.rows.slice(0, input.limit).reverse();
    return {
      messages: rows.map(serializeMessage),
      hasMore,
      nextBefore: rows.length > 0 ? Number(rows[0].seq) : null,
    };
  }

  /**
   * @param {{ roomId: string, userId: string, afterRevision: number, limit: number }} input
   */
  async function changes(input) {
    await requireMember(input.roomId, input.userId);
    const roomRevisionResult = await repository.roomRevision(input.roomId);
    if (roomRevisionResult.rowCount === 0) throw errors.notFound('Room not found.');
    const roomRevision = Number(roomRevisionResult.rows[0].revision);
    if (input.afterRevision >= roomRevision) {
      return { messages: [], hasMore: false, cursor: roomRevision, roomRevision };
    }
    const result = await repository.changes(input.roomId, input.afterRevision, input.limit);
    const hasMore = result.rows.length > input.limit;
    const rows = result.rows.slice(0, input.limit);
    const cursor = hasMore
      ? Number(rows[rows.length - 1].revision)
      : roomRevision;
    return {
      messages: rows.map(serializeMessage),
      hasMore,
      cursor,
      roomRevision,
    };
  }

  /**
   * @param {{ roomId: string, userId: string, query: string, limit: number }} input
   */
  async function search(input) {
    await requireMember(input.roomId, input.userId);
    const result = await repository.search(input.roomId, input.query, input.limit);
    return result.rows.map(serializeMessage);
  }

  return { send, edit, remove, history, changes, search, serializeMessage };
}

/** @typedef {ReturnType<typeof createMessagesService>} MessagesService */
