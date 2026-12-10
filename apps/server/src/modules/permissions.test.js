import { describe, expect, it } from 'vitest';
import {
  canActOnMember,
  canDeleteMessage,
  canEditMessage,
  isMember,
  isModerator,
  isOwner,
  rank,
} from './permissions.js';

describe('room permissions', () => {
  it('ranks roles and treats unknown roles as non-members', () => {
    expect(rank('owner')).toBeGreaterThan(rank('moderator'));
    expect(rank('moderator')).toBeGreaterThan(rank('member'));
    expect(rank(null)).toBe(-1);
    expect(rank('ghost')).toBe(-1);
    expect(isMember('member')).toBe(true);
    expect(isModerator('member')).toBe(false);
    expect(isOwner('moderator')).toBe(false);
  });

  it('prevents moderators from acting on peers or owners', () => {
    expect(canActOnMember('owner', 'moderator')).toBe(true);
    expect(canActOnMember('moderator', 'member')).toBe(true);
    expect(canActOnMember('moderator', 'moderator')).toBe(false);
    expect(canActOnMember('member', 'member')).toBe(false);
  });

  it('limits edits to the author inside the room', () => {
    expect(canEditMessage('member', 'u1', 'u1')).toBe(true);
    expect(canEditMessage('owner', 'u1', 'u2')).toBe(false);
    expect(canEditMessage(null, 'u1', 'u1')).toBe(false);
  });

  it('lets authors and moderators delete messages', () => {
    expect(canDeleteMessage('member', 'u1', 'u1')).toBe(true);
    expect(canDeleteMessage('moderator', 'u1', 'u2')).toBe(true);
    expect(canDeleteMessage('member', 'u1', 'u2')).toBe(false);
  });
});
