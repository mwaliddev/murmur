import { describe, expect, it } from 'vitest';
import {
  applyMessageEvent,
  hasRevisionGap,
  mergeChanges,
  mergeMessages,
  pendingMessage,
  sortMessages,
  upsertMessage,
} from './merge.js';

/** @param {Partial<import('./merge.js').Message> & { id: string, seq: number }} overrides */
function message(overrides) {
  return {
    roomId: 'room-1',
    sender: { id: 'user-1', displayName: 'Ada', avatarInitials: 'AD' },
    clientMessageId: null,
    body: 'hello',
    createdAt: '2026-01-01T00:00:00.000Z',
    editedAt: null,
    deletedAt: null,
    revision: overrides.seq,
    ...overrides,
  };
}

describe('message merging', () => {
  it('sorts by seq regardless of arrival order', () => {
    const sorted = sortMessages([message({ id: 'b', seq: 2 }), message({ id: 'a', seq: 1 })]);
    expect(sorted.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('is idempotent and ignores stale revisions', () => {
    const original = message({ id: 'a', seq: 1, revision: 2, body: 'new' });
    const stale = message({ id: 'a', seq: 1, revision: 1, body: 'old' });
    expect(upsertMessage([original], stale)[0].body).toBe('new');
    expect(mergeMessages([original], [original])).toHaveLength(1);
  });

  it('applies a newer revision of the same message', () => {
    const edited = message({ id: 'a', seq: 1, revision: 4, body: 'edited' });
    expect(upsertMessage([message({ id: 'a', seq: 1, revision: 2 })], edited)[0].body).toBe('edited');
  });

  it('does not advance the cursor across a revision gap', () => {
    const room = { messages: [], revision: 3, lastSeq: 0 };
    const next = applyMessageEvent(room, message({ id: 'a', seq: 1, revision: 9 }), 9);
    expect(next.revision).toBe(3);
    expect(hasRevisionGap(3, 9)).toBe(true);
  });

  it('advances contiguous revisions and merges catch-up batches', () => {
    const room = { messages: [message({ id: 'a', seq: 1 })], revision: 1, lastSeq: 1 };
    const next = applyMessageEvent(room, message({ id: 'b', seq: 2, revision: 2 }), 2);
    expect(next.revision).toBe(2);
    const caughtUp = mergeChanges(next, [message({ id: 'c', seq: 3 })], 3);
    expect(caughtUp.messages.map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(caughtUp.revision).toBe(3);
  });

  it('renders optimistic messages after confirmed history', () => {
    const pending = pendingMessage(
      {
        clientMessageId: 'client-1',
        roomId: 'room-1',
        body: 'draft',
        createdAt: '2026-01-01T00:00:00.000Z',
        status: 'sending',
        userId: 'user-1',
        displayName: 'Ada',
        avatarInitials: 'AD',
      },
      0,
    );
    expect(pending.pending).toBe(true);
    expect(pending.seq).toBeGreaterThan(Number.MAX_SAFE_INTEGER - 20_000);
    expect(pending.sender.displayName).toBe('Ada');
  });
});
