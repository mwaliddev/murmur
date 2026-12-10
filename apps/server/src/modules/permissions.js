import { ROLE_RANK } from '@murmur/shared';

/**
 * Pure permission helpers. These are unit-tested and reused by HTTP and socket
 * handlers so transport and business rules cannot drift apart.
 * @param {string | null | undefined} role
 */
export function rank(role) {
  return role ? (ROLE_RANK[role] ?? -1) : -1;
}

/** @param {string | null | undefined} role */
export function isMember(role) {
  return rank(role) >= 0;
}

/** @param {string | null | undefined} role */
export function isModerator(role) {
  return rank(role) >= ROLE_RANK.moderator;
}

/** @param {string | null | undefined} role */
export function isOwner(role) {
  return rank(role) === ROLE_RANK.owner;
}

/**
 * A moderator can act on lower-ranked members; nobody can act on the owner.
 * @param {string | null | undefined} actorRole
 * @param {string | null | undefined} targetRole
 */
export function canActOnMember(actorRole, targetRole) {
  return isModerator(actorRole) && rank(actorRole) > rank(targetRole);
}

/**
 * @param {string | null | undefined} role
 * @param {string} senderId
 * @param {string} userId
 */
export function canEditMessage(role, senderId, userId) {
  return isMember(role) && senderId === userId;
}

/**
 * @param {string | null | undefined} role
 * @param {string} senderId
 * @param {string} userId
 */
export function canDeleteMessage(role, senderId, userId) {
  return isMember(role) && (senderId === userId || isModerator(role));
}
