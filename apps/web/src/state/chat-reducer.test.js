import { describe, expect, it } from 'vitest';
import { chatReducer, emptyRoomData, initialChatState } from './chat-reducer.js';

/** @param {Partial<import('../lib/merge.js').Message> & { id: string, seq: number }} overrides */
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

const room = { id: 'room-1', name: 'Lobby', unreadCount: 0, lastSeq: 0 };

function withRoom() {
  return chatReducer(initialChatState, { type: 'rooms/set', rooms: [room] });
}

describe('chat reducer', () => {
  it('creates room state once and preserves it while updating room metadata', () => {
    const state = withRoom();
    expect(state.roomData['room-1']).toEqual({ ...emptyRoomData('room-1'), room });
    const next = chatReducer(state, { type: 'rooms/upsert', room: { ...room, name: 'Lounge' } });
    expect(next.rooms[0].name).toBe('Lounge');
    expect(next.roomData['room-1'].messages).toEqual([]);
  });

  it('deduplicates pending messages and clears them on ack', () => {
    const item = {
      clientMessageId: 'client-1',
      roomId: 'room-1',
      body: 'hello',
      createdAt: '2026-01-01T00:00:00.000Z',
      status: 'sending',
      userId: 'user-1',
      displayName: 'Ada',
      avatarInitials: 'AD',
    };
    let state = chatReducer(withRoom(), { type: 'pending/add', item });
    state = chatReducer(state, { type: 'pending/add', item });
    expect(state.pending).toHaveLength(1);
    const confirmed = message({ id: 'm1', seq: 1, clientMessageId: 'client-1', revision: 1 });
    state = chatReducer(state, { type: 'message/ack', roomId: 'room-1', message: confirmed, revision: 1 });
    expect(state.pending).toHaveLength(0);
    expect(state.roomData['room-1'].messages[0].id).toBe('m1');
  });

  it('increments unread only for inactive rooms', () => {
    let state = chatReducer(withRoom(), { type: 'room/activate', roomId: 'room-1' });
    state = chatReducer(state, {
      type: 'message/event',
      roomId: 'room-1',
      message: message({ id: 'm1', seq: 1 }),
      revision: 1,
    });
    expect(state.rooms[0].unreadCount).toBe(0);
    state = chatReducer({ ...state, activeRoomId: 'other' }, {
      type: 'message/event',
      roomId: 'room-1',
      message: message({ id: 'm2', seq: 2 }),
      revision: 2,
    });
    expect(state.rooms[0].unreadCount).toBe(1);
    state = chatReducer(state, { type: 'room/read', roomId: 'room-1' });
    expect(state.rooms[0].unreadCount).toBe(0);
  });

  it('tracks presence, typing and search state', () => {
    let state = withRoom();
    state = chatReducer(state, { type: 'presence/set', roomId: 'room-1', userIds: ['u1', 'u2'] });
    expect(state.roomData['room-1'].onlineUserIds).toHaveLength(2);
    expect(state.rooms[0].onlineCount).toBe(2);
    state = chatReducer(state, { type: 'presence/changed', roomId: 'room-1', userId: 'u1', online: false });
    expect(state.roomData['room-1'].onlineUserIds).toEqual(['u2']);
    state = chatReducer(state, {
      type: 'typing/changed',
      roomId: 'room-1',
      userId: 'u2',
      displayName: 'Grace',
      typing: true,
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    expect(state.roomData['room-1'].typing.u2.displayName).toBe('Grace');
    state = chatReducer(state, {
      type: 'typing/prune',
      roomId: 'room-1',
      now: '2026-01-01T00:00:00.000Z',
    });
    expect(state.roomData['room-1'].typing.u2).toBeDefined();
    state = chatReducer(state, {
      type: 'search/set',
      roomId: 'room-1',
      results: [message({ id: 'm1', seq: 1 })],
    });
    expect(state.roomData['room-1'].search).toHaveLength(1);
  });

  it('removes a room and clears the active selection', () => {
    let state = chatReducer(withRoom(), { type: 'room/activate', roomId: 'room-1' });
    state = chatReducer(state, { type: 'rooms/remove', roomId: 'room-1' });
    expect(state.rooms).toHaveLength(0);
    expect(state.activeRoomId).toBeNull();
    expect(state.roomData['room-1']).toBeUndefined();
  });
});
