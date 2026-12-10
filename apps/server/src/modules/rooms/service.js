import { randomBytes } from 'node:crypto';
import { ROOM_COLORS_BY_KEY } from '@murmur/shared';
import { errors } from '../../lib/errors.js';
import { hashToken } from '../auth/service.js';
import { canActOnMember, isModerator, isOwner, rank } from '../permissions.js';

/**
 * @param {{
 *   repository: import('./repository.js').RoomsRepository,
 *   presence?: import('../presence/service.js').PresenceService,
 * }} options
 */
export function createRoomsService({ repository, presence }) {
  /** @param {Record<string, any>} row */
  function serializeRoom(row) {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      visibility: row.visibility,
      colorKey: ROOM_COLORS_BY_KEY[row.color_key] ? row.color_key : 'indigo',
      ownerId: row.owner_id,
      revision: Number(row.revision),
      lastSeq: Number(row.last_seq),
      lastMessageAt: row.last_message_at ? new Date(row.last_message_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
      role: row.role ?? null,
      joined: Boolean(row.joined ?? row.role),
      unreadCount: Number(row.unread_count ?? 0),
      memberCount: Number(row.member_count ?? 0),
      onlineCount: Number(row.online_count ?? 0),
    };
  }

  /** @param {Record<string, any>} row */
  function serializeMember(row) {
    return {
      id: row.id,
      displayName: row.display_name,
      avatarInitials: row.avatar_initials,
      role: row.role,
      joinedAt: new Date(row.joined_at).toISOString(),
    };
  }

  /** @param {string} userId */
  async function listRooms(userId) {
    const result = await repository.listVisible(userId);
    let counts = {};
    if (presence) {
      try {
        counts = await presence.onlineCounts(result.rows.filter((row) => row.joined).map((row) => row.id));
      } catch {
        counts = {};
      }
    }
    return result.rows.map((row) => serializeRoom({ ...row, online_count: counts[row.id] ?? 0 }));
  }

  /** @param {string} roomId @param {string} userId */
  async function getRoom(roomId, userId) {
    const result = await repository.findById(roomId);
    const row = result.rows[0];
    if (!row) throw errors.notFound('Room not found.');
    const membership = await repository.membership(roomId, userId);
    if (row.visibility === 'private' && membership.rowCount === 0) {
      throw errors.notFound('Room not found.');
    }
    const withExtra = await repository.listVisible(userId);
    const full = withExtra.rows.find((candidate) => candidate.id === roomId);
    let onlineCount = 0;
    if (presence && membership.rowCount > 0) {
      try {
        onlineCount = await presence.onlineCount(roomId);
      } catch {
        onlineCount = 0;
      }
    }
    return serializeRoom({
      ...row,
      role: membership.rows[0]?.role ?? null,
      joined: membership.rowCount > 0,
      member_count: full?.member_count ?? 0,
      unread_count: full?.unread_count ?? 0,
      online_count: onlineCount,
    });
  }

  /**
   * @param {{ name: string, description: string, visibility: string, colorKey: string }} input
   * @param {string} ownerId
   */
  async function createRoom(input, ownerId) {
    const row = await repository.create({ ...input, ownerId });
    return {
      room: serializeRoom({ ...row, role: 'owner', joined: true, member_count: 1 }),
      membership: { userId: ownerId, role: 'owner', action: 'joined' },
    };
  }

  /** @param {string} roomId @param {string} userId */
  async function membership(roomId, userId) {
    const result = await repository.membership(roomId, userId);
    return result.rows[0] ?? null;
  }

  /** @param {string} roomId @param {string} userId */
  async function requireMember(roomId, userId) {
    const member = await membership(roomId, userId);
    if (!member) throw errors.forbidden('Join this room to continue.');
    return member;
  }

  /** @param {string} roomId @param {string} userId */
  async function requireModerator(roomId, userId) {
    const member = await requireMember(roomId, userId);
    if (!isModerator(member.role)) throw errors.forbidden('Moderator access required.');
    return member;
  }

  /** @param {string} roomId @param {string} userId */
  async function members(roomId, userId) {
    await requireMember(roomId, userId);
    const result = await repository.members(roomId);
    return result.rows.map(serializeMember);
  }

  /** @param {string} roomId @param {string} userId */
  async function join(roomId, userId) {
    const result = await repository.findById(roomId);
    const row = result.rows[0];
    if (!row) throw errors.notFound('Room not found.');
    const existing = await repository.membership(roomId, userId);
    if (existing.rowCount > 0) {
      return {
        room: await getRoom(roomId, userId),
        changed: false,
        membership: existing.rows[0],
      };
    }
    if (row.visibility === 'private') {
      throw errors.forbidden('Private rooms can only be joined with an invite.');
    }
    await repository.addMember(roomId, userId);
    return {
      room: await getRoom(roomId, userId),
      changed: true,
      membership: { user_id: userId, role: 'member' },
    };
  }

  /** @param {string} roomId @param {string} userId */
  async function leave(roomId, userId) {
    const member = await requireMember(roomId, userId);
    if (isOwner(member.role)) {
      throw errors.forbidden('Owners cannot leave their own room. Transfer ownership first.');
    }
    await repository.removeMember(roomId, userId);
    return { roomId, userId, role: member.role, action: 'left' };
  }

  /**
   * @param {string} roomId
   * @param {string} actorId
   * @param {string} targetId
   */
  async function removeMember(roomId, actorId, targetId) {
    const actor = await requireModerator(roomId, actorId);
    const target = await membership(roomId, targetId);
    if (!target) throw errors.notFound('Member not found.');
    if (!canActOnMember(actor.role, target.role)) {
      throw errors.forbidden('You cannot remove this member.');
    }
    await repository.removeMember(roomId, targetId);
    return { roomId, userId: targetId, role: target.role, action: 'removed', actorId };
  }

  /**
   * @param {string} roomId
   * @param {string} actorId
   * @param {string} targetId
   * @param {string} role
   */
  async function setRole(roomId, actorId, targetId, role) {
    const actor = await requireMember(roomId, actorId);
    if (!isOwner(actor.role)) throw errors.forbidden('Only the owner can change roles.');
    const target = await membership(roomId, targetId);
    if (!target) throw errors.notFound('Member not found.');
    if (isOwner(target.role)) throw errors.forbidden('The owner role cannot be changed.');
    if (role === 'owner') throw errors.forbidden('Ownership transfer is not supported.');
    if (rank(role) === rank(target.role)) {
      return { roomId, userId: targetId, role, action: 'role_changed', actorId, changed: false };
    }
    await repository.setRole(roomId, targetId, role);
    return { roomId, userId: targetId, role, action: 'role_changed', actorId, changed: true };
  }

  /**
   * @param {string} roomId
   * @param {string} actorId
   * @param {{ name?: string, description?: string, colorKey?: string }} changes
   */
  async function updateRoom(roomId, actorId, changes) {
    const actor = await requireMember(roomId, actorId);
    if (!isOwner(actor.role)) throw errors.forbidden('Only the owner can edit this room.');
    const result = await repository.update(roomId, changes);
    if (!result.rows[0]) throw errors.notFound('Room not found.');
    return getRoom(roomId, actorId);
  }

  /**
   * @param {string} roomId
   * @param {string} actorId
   * @param {number} expiresInMinutes
   */
  async function createInvite(roomId, actorId, expiresInMinutes) {
    await requireModerator(roomId, actorId);
    const token = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + expiresInMinutes * 60_000);
    const result = await repository.createInvite({
      roomId,
      createdBy: actorId,
      tokenHash: hashToken(token),
      expiresAt,
      maxUses: null,
    });
    return {
      token,
      invite: {
        id: result.rows[0].id,
        roomId,
        expiresAt: new Date(result.rows[0].expires_at).toISOString(),
        createdAt: new Date(result.rows[0].created_at).toISOString(),
      },
    };
  }

  /** @param {string} roomId @param {string} actorId */
  async function listInvites(roomId, actorId) {
    await requireModerator(roomId, actorId);
    const result = await repository.invites(roomId);
    return result.rows.map((row) => ({
      id: row.id,
      expiresAt: new Date(row.expires_at).toISOString(),
      maxUses: row.max_uses,
      usedCount: row.used_count,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  /** @param {string} token */
  async function inviteInfo(token) {
    const result = await repository.findInvite(hashToken(token));
    const invite = result.rows[0];
    if (!invite || invite.revoked_at || new Date(invite.expires_at).getTime() <= Date.now()) {
      throw errors.notFound('This invite is invalid or has expired.');
    }
    if (invite.max_uses !== null && invite.used_count >= invite.max_uses) {
      throw errors.notFound('This invite has already been used.');
    }
    return {
      roomId: invite.room_id,
      roomName: invite.room_name,
      visibility: invite.visibility,
      colorKey: invite.color_key,
      expiresAt: new Date(invite.expires_at).toISOString(),
    };
  }

  /** @param {string} token @param {string} userId */
  async function acceptInvite(token, userId) {
    const result = await repository.acceptInvite(hashToken(token), userId);
    if (result.status !== 'accepted') {
      const messages = {
        not_found: 'This invite is invalid.',
        revoked: 'This invite was revoked.',
        expired: 'This invite has expired.',
        exhausted: 'This invite has already been used.',
      };
      throw errors.notFound(messages[result.status] ?? 'This invite cannot be used.');
    }
    return {
      room: await getRoom(result.roomId, userId),
      changed: !result.alreadyMember,
      roomId: result.roomId,
    };
  }

  /** @param {string} roomId @param {string} userId @param {number} seq */
  async function markRead(roomId, userId, seq) {
    await requireMember(roomId, userId);
    const result = await repository.updateRead(roomId, userId, seq);
    return { roomId, seq: Number(result.rows[0]?.last_read_seq ?? 0) };
  }

  return {
    serializeRoom,
    listRooms,
    getRoom,
    createRoom,
    membership,
    requireMember,
    requireModerator,
    members,
    join,
    leave,
    removeMember,
    setRole,
    updateRoom,
    createInvite,
    listInvites,
    inviteInfo,
    acceptInvite,
    markRead,
  };
}

/** @typedef {ReturnType<typeof createRoomsService>} RoomsService */
