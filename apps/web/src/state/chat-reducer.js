import {
  applyMessageEvent,
  mergeChanges,
  mergeMessages,
  sortMessages,
} from '../lib/merge.js';

/** @typedef {import('../lib/merge.js').Message} Message */

/** @param {string} roomId */
export function emptyRoomData(roomId) {
  return {
    roomId,
    messages: /** @type {Message[]} */ ([]),
    revision: 0,
    lastSeq: 0,
    historyLoaded: false,
    hasMore: true,
    loadingHistory: false,
    members: [],
    onlineUserIds: [],
    typing: {},
    search: null,
    searchLoading: false,
    error: null,
  };
}

export const initialChatState = {
  rooms: [],
  activeRoomId: null,
  roomData: {},
  pending: [],
  connection: 'connecting',
  connectionError: null,
};

/**
 * @param {typeof initialChatState} state
 * @param {any} action
 */
export function chatReducer(state, action) {
  switch (action.type) {
    case 'rooms/set': {
      const rooms = action.rooms;
      const roomData = { ...state.roomData };
      for (const room of rooms) {
        if (!roomData[room.id]) roomData[room.id] = emptyRoomData(room.id);
        roomData[room.id] = { ...roomData[room.id], room };
      }
      return { ...state, rooms, roomData };
    }
    case 'rooms/upsert': {
      const room = action.room;
      const rooms = state.rooms.some((candidate) => candidate.id === room.id)
        ? state.rooms.map((candidate) => (candidate.id === room.id ? { ...candidate, ...room } : candidate))
        : [room, ...state.rooms];
      return {
        ...state,
        rooms,
        roomData: {
          ...state.roomData,
          [room.id]: { ...(state.roomData[room.id] ?? emptyRoomData(room.id)), room },
        },
      };
    }
    case 'rooms/remove': {
      const rooms = state.rooms.filter((room) => room.id !== action.roomId);
      const roomData = { ...state.roomData };
      delete roomData[action.roomId];
      return {
        ...state,
        rooms,
        roomData,
        activeRoomId: state.activeRoomId === action.roomId ? null : state.activeRoomId,
      };
    }
    case 'room/activate': {
      const data = state.roomData[action.roomId] ?? emptyRoomData(action.roomId);
      return {
        ...state,
        activeRoomId: action.roomId,
        roomData: {
          ...state.roomData,
          [action.roomId]: { ...data, search: null },
        },
        rooms: state.rooms.map((room) =>
          room.id === action.roomId ? { ...room, unreadCount: 0 } : room,
        ),
      };
    }
    case 'room/snapshot': {
      const previous = state.roomData[action.roomId] ?? emptyRoomData(action.roomId);
      const merged = mergeMessages(previous.messages, action.messages);
      return {
        ...state,
        roomData: {
          ...state.roomData,
          [action.roomId]: {
            ...previous,
            room: action.room ?? previous.room,
            messages: merged,
            revision: Math.max(previous.revision, action.revision),
            lastSeq: Math.max(
              previous.lastSeq,
              action.lastSeq ?? 0,
              ...action.messages.map((/** @type {Message} */ message) => message.seq),
            ),
            historyLoaded: true,
            hasMore: action.hasMore,
            loadingHistory: false,
            error: null,
          },
        },
      };
    }
    case 'history/prepend': {
      const previous = state.roomData[action.roomId];
      if (!previous) return state;
      return {
        ...state,
        roomData: {
          ...state.roomData,
          [action.roomId]: {
            ...previous,
            messages: mergeMessages(previous.messages, action.messages),
            hasMore: action.hasMore,
            loadingHistory: false,
          },
        },
      };
    }
    case 'history/loading': {
      const previous = state.roomData[action.roomId];
      if (!previous) return state;
      return {
        ...state,
        roomData: {
          ...state.roomData,
          [action.roomId]: { ...previous, loadingHistory: action.loading },
        },
      };
    }
    case 'changes/merge': {
      const previous = state.roomData[action.roomId] ?? emptyRoomData(action.roomId);
      return {
        ...state,
        roomData: {
          ...state.roomData,
          [action.roomId]: mergeChanges(previous, action.messages, action.cursor),
        },
      };
    }
    case 'message/ack': {
      const previous = state.roomData[action.roomId] ?? emptyRoomData(action.roomId);
      const withoutPending = state.pending.filter(
        (item) => item.clientMessageId !== action.message.clientMessageId,
      );
      return {
        ...state,
        pending: withoutPending,
        roomData: {
          ...state.roomData,
          [action.roomId]: applyMessageEvent(previous, action.message, action.revision),
        },
      };
    }
    case 'message/event': {
      const previous = state.roomData[action.roomId] ?? emptyRoomData(action.roomId);
      const pending = action.message.clientMessageId
        ? state.pending.filter((item) => item.clientMessageId !== action.message.clientMessageId)
        : state.pending;
      const data = applyMessageEvent(previous, action.message, action.revision);
      const isActive = state.activeRoomId === action.roomId;
      return {
        ...state,
        pending,
        roomData: { ...state.roomData, [action.roomId]: data },
        rooms: state.rooms.map((room) => {
          if (room.id !== action.roomId) return room;
          return {
            ...room,
            lastSeq: Math.max(room.lastSeq ?? 0, action.message.seq),
            lastMessageAt: action.message.createdAt,
            unreadCount: isActive || action.self ? room.unreadCount ?? 0 : (room.unreadCount ?? 0) + 1,
          };
        }),
      };
    }
    case 'pending/add': {
      if (state.pending.some((item) => item.clientMessageId === action.item.clientMessageId)) {
        return state;
      }
      return { ...state, pending: [...state.pending, action.item] };
    }
    case 'pending/restore': {
      const existing = new Set(state.pending.map((item) => item.clientMessageId));
      const restored = action.items.filter(
        (/** @type {{ clientMessageId: string }} */ item) => !existing.has(item.clientMessageId),
      );
      return { ...state, pending: [...state.pending, ...restored] };
    }
    case 'pending/status': {
      return {
        ...state,
        pending: state.pending.map((item) =>
          item.clientMessageId === action.clientMessageId
            ? { ...item, status: action.status, error: action.error ?? null }
            : item,
        ),
      };
    }
    case 'pending/remove': {
      return {
        ...state,
        pending: state.pending.filter((item) => item.clientMessageId !== action.clientMessageId),
      };
    }
    case 'members/set': {
      const previous = state.roomData[action.roomId] ?? emptyRoomData(action.roomId);
      return {
        ...state,
        roomData: {
          ...state.roomData,
          [action.roomId]: { ...previous, members: action.members },
        },
      };
    }
    case 'presence/set': {
      const previous = state.roomData[action.roomId] ?? emptyRoomData(action.roomId);
      return {
        ...state,
        roomData: {
          ...state.roomData,
          [action.roomId]: { ...previous, onlineUserIds: action.userIds },
        },
        rooms: state.rooms.map((room) =>
          room.id === action.roomId ? { ...room, onlineCount: action.userIds.length } : room,
        ),
      };
    }
    case 'presence/changed': {
      const previous = state.roomData[action.roomId] ?? emptyRoomData(action.roomId);
      const set = new Set(previous.onlineUserIds);
      if (action.online) set.add(action.userId);
      else set.delete(action.userId);
      return {
        ...state,
        roomData: {
          ...state.roomData,
          [action.roomId]: { ...previous, onlineUserIds: [...set] },
        },
        rooms: state.rooms.map((room) =>
          room.id === action.roomId ? { ...room, onlineCount: set.size } : room,
        ),
      };
    }
    case 'typing/changed': {
      const previous = state.roomData[action.roomId] ?? emptyRoomData(action.roomId);
      const typing = { ...previous.typing };
      if (action.typing) {
        typing[action.userId] = {
          displayName: action.displayName,
          expiresAt: action.expiresAt,
        };
      } else {
        delete typing[action.userId];
      }
      return {
        ...state,
        roomData: { ...state.roomData, [action.roomId]: { ...previous, typing } },
      };
    }
    case 'typing/prune': {
      const previous = state.roomData[action.roomId];
      if (!previous) return state;
      const now = Date.parse(action.now);
      const typing = Object.fromEntries(
        Object.entries(previous.typing).filter(
          ([, value]) => Date.parse(/** @type {{ expiresAt: string }} */ (value).expiresAt) > now,
        ),
      );
      return {
        ...state,
        roomData: { ...state.roomData, [action.roomId]: { ...previous, typing } },
      };
    }
    case 'search/set': {
      const previous = state.roomData[action.roomId];
      if (!previous) return state;
      return {
        ...state,
        roomData: {
          ...state.roomData,
          [action.roomId]: { ...previous, search: action.results, searchLoading: false },
        },
      };
    }
    case 'search/clear': {
      const previous = state.roomData[action.roomId];
      if (!previous) return state;
      return {
        ...state,
        roomData: { ...state.roomData, [action.roomId]: { ...previous, search: null } },
      };
    }
    case 'search/loading': {
      const previous = state.roomData[action.roomId];
      if (!previous) return state;
      return {
        ...state,
        roomData: {
          ...state.roomData,
          [action.roomId]: { ...previous, searchLoading: action.loading },
        },
      };
    }
    case 'connection/set':
      return {
        ...state,
        connection: action.connection,
        connectionError: action.error ?? null,
      };
    case 'room/read': {
      return {
        ...state,
        rooms: state.rooms.map((room) =>
          room.id === action.roomId ? { ...room, unreadCount: 0 } : room,
        ),
      };
    }
    case 'room/error': {
      const previous = state.roomData[action.roomId];
      if (!previous) return state;
      return {
        ...state,
        roomData: {
          ...state.roomData,
          [action.roomId]: { ...previous, error: action.error },
        },
      };
    }
    default:
      return state;
  }
}

/**
 * Confirmed messages plus optimistic/pending items for one room, in display
 * order. Pending items always trail confirmed messages.
 * @param {typeof initialChatState} state
 * @param {string | null} roomId
 * @param {(item: any, index: number) => any} toPending
 */
export function visibleMessages(state, roomId, toPending) {
  if (!roomId) return [];
  const data = state.roomData[roomId];
  const confirmed = data ? sortMessages(data.messages) : [];
  const pending = state.pending
    .filter((item) => item.roomId === roomId)
    .map((item, index) => toPending(item, index));
  return [...confirmed, ...pending];
}
