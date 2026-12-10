import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  authApi,
  messagesApi,
  roomsApi,
  ApiError,
  setCsrfToken,
} from '../lib/api.js';
import { MurmurSocket, SocketError } from '../lib/socket.js';
import { hasRevisionGap, pendingMessage } from '../lib/merge.js';
import { loadOutbox, saveOutbox } from '../lib/storage.js';
import { chatReducer, initialChatState, visibleMessages } from '../state/chat-reducer.js';

const ChatContext = createContext(/** @type {any} */ (null));

export function useChat() {
  const value = useContext(ChatContext);
  if (!value) throw new Error('useChat must be used inside ChatProvider');
  return value;
}

/**
 * @param {{
 *   user: any,
 *   onLogout: () => void,
 *   onUserUpdate: (user: any) => void,
 *   children: React.ReactNode,
 * }} props
 */
export function ChatProvider({ user, onLogout, onUserUpdate, children }) {
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const [toasts, setToasts] = useState([]);
  const stateRef = useRef(state);
  const socketRef = useRef(/** @type {MurmurSocket | null} */ (null));
  const flushRef = useRef(false);
  const retryTimerRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));
  const resyncingRef = useRef(new Set());
  const activeRef = useRef(/** @type {string | null} */ (null));

  useEffect(() => {
    stateRef.current = state;
    activeRef.current = state.activeRoomId;
  }, [state]);

  useEffect(() => {
    saveOutbox(user.id, state.pending);
  }, [state.pending, user.id]);

  const addToast = useCallback((message, tone = 'info') => {
    const id = crypto.randomUUID();
    setToasts((current) => [...current, { id, message, tone }]);
    setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 6_000);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const handleError = useCallback(
    (error) => {
      if (error instanceof ApiError && error.status === 401) {
        onLogout();
        return;
      }
      addToast(/** @type {Error} */ (error).message || 'Something went wrong.', 'error');
    },
    [addToast, onLogout],
  );

  const refreshRooms = useCallback(async () => {
    const data = await roomsApi.list();
    dispatch({ type: 'rooms/set', rooms: data.rooms });
    return data.rooms;
  }, []);

  const refreshMembers = useCallback(
    async (roomId) => {
      try {
        const data = await roomsApi.members(roomId);
        dispatch({ type: 'members/set', roomId, members: data.members });
      } catch (error) {
        if (error instanceof ApiError && error.status === 403) return;
        handleError(error);
      }
    },
    [handleError],
  );

  const catchUpFrom = useCallback(async (roomId, startRevision) => {
    let cursor = startRevision;
    for (let page = 0; page < 20; page += 1) {
      const result = await messagesApi.changes(roomId, cursor);
      dispatch({
        type: 'changes/merge',
        roomId,
        messages: result.messages,
        cursor: result.cursor,
      });
      cursor = Number(result.cursor);
      if (!result.hasMore) break;
    }
  }, []);

  const resyncRoom = useCallback(
    async (roomId) => {
      if (resyncingRef.current.has(roomId)) return;
      resyncingRef.current.add(roomId);
      try {
        const current = stateRef.current.roomData[roomId];
        if (!current) return;
        await catchUpFrom(roomId, current.revision);
      } catch (error) {
        if (error instanceof ApiError && error.status === 403) return;
        handleError(error);
      } finally {
        resyncingRef.current.delete(roomId);
      }
    },
    [catchUpFrom, handleError],
  );

  const subscribeRoom = useCallback(
    async (roomId) => {
      const socket = socketRef.current;
      if (!socket || stateRef.current.connection !== 'open') return;
      try {
        const ack = await socket.request('room.subscribe', { roomId });
        const data = ack.data;
        if (data.room) dispatch({ type: 'rooms/upsert', room: data.room });
        if (Array.isArray(data.onlineUserIds)) {
          dispatch({ type: 'presence/set', roomId, userIds: data.onlineUserIds });
        }
        const current = stateRef.current.roomData[roomId]?.revision ?? 0;
        if (data.revision > current) await resyncRoom(roomId);
      } catch (error) {
        if (error instanceof SocketError && error.code === 'FORBIDDEN') {
          dispatch({ type: 'rooms/remove', roomId });
        } else if (!(error instanceof SocketError && error.code === 'OFFLINE')) {
          handleError(error);
        }
      }
    },
    [handleError, resyncRoom],
  );

  const flushOutbox = useCallback(async () => {
    if (flushRef.current) return;
    if (stateRef.current.connection !== 'open') return;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    flushRef.current = true;
    try {
      const queue = stateRef.current.pending.filter((item) => item.status === 'sending');
      for (const item of queue) {
        const socket = socketRef.current;
        if (!socket || stateRef.current.connection !== 'open') break;
        try {
          const ack = await socket.request('message.send', {
            roomId: item.roomId,
            clientMessageId: item.clientMessageId,
            body: item.body,
          });
          const message = ack.data.message;
          dispatch({
            type: 'message/ack',
            roomId: item.roomId,
            message,
            revision: message.revision,
          });
        } catch (error) {
          if (error instanceof SocketError && error.retryable) {
            // Keep the item queued. The next reconnect or retry timer replays it
            // in order; the server's unique key makes a duplicate send harmless.
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              void flushOutbox();
            }, 2_000);
            break;
          }
          dispatch({
            type: 'pending/status',
            clientMessageId: item.clientMessageId,
            status: 'failed',
            error: /** @type {Error} */ (error).message,
          });
          break;
        }
      }
    } finally {
      flushRef.current = false;
    }
  }, []);

  const handleFrame = useCallback(
    (frame) => {
      if (frame.type === 'message.created' || frame.type === 'message.updated' || frame.type === 'message.deleted') {
        const { message, revision } = frame.payload;
        if (!message || !message.id) return;
        const current = stateRef.current.roomData[message.roomId]?.revision ?? 0;
        const gap = hasRevisionGap(current, Number(revision));
        dispatch({
          type: 'message/event',
          roomId: message.roomId,
          message,
          revision: Number(revision),
          self: message.sender.id === user.id,
        });
        if (gap) void resyncRoom(message.roomId);
        return;
      }
      if (frame.type === 'presence.changed') {
        const payload = frame.payload;
        dispatch({
          type: 'presence/changed',
          roomId: payload.roomId,
          userId: payload.userId,
          online: payload.online,
        });
        return;
      }
      if (frame.type === 'typing.changed') {
        const payload = frame.payload;
        if (payload.userId === user.id) return;
        dispatch({
          type: 'typing/changed',
          roomId: payload.roomId,
          userId: payload.userId,
          displayName: payload.displayName,
          typing: payload.typing,
          expiresAt: payload.expiresAt,
        });
        return;
      }
      if (frame.type === 'membership.changed') {
        const payload = frame.payload;
        if (payload.userId === user.id && ['removed', 'left'].includes(payload.action)) {
          dispatch({ type: 'rooms/remove', roomId: payload.roomId });
          addToast(
            payload.action === 'removed'
              ? 'You were removed from that room.'
              : 'You left the room.',
            'info',
          );
        }
        void refreshRooms().catch(handleError);
        if (activeRef.current === payload.roomId) {
          void refreshMembers(payload.roomId);
        }
        return;
      }
      if (frame.type === 'error') {
        if (frame.payload.code === 'RESYNC_REQUIRED') {
          for (const room of stateRef.current.rooms) {
            if (room.joined) void resyncRoom(room.id);
          }
          return;
        }
        addToast(/** @type {string} */ (frame.payload.message ?? 'Server error.'), 'error');
      }
    },
    [addToast, handleError, refreshMembers, refreshRooms, resyncRoom, user.id],
  );

  const onSocketOpen = useCallback(async () => {
    try {
      const rooms = await refreshRooms();
      for (const room of rooms) {
        if (room.joined) await subscribeRoom(room.id);
      }
    } catch (error) {
      handleError(error);
    }
    void flushOutbox();
  }, [flushOutbox, handleError, refreshRooms, subscribeRoom]);

  useEffect(() => {
    const restored = loadOutbox(user.id).map((item) => ({ ...item, status: 'sending' }));
    if (restored.length > 0) dispatch({ type: 'pending/restore', items: restored });
    const socket = new MurmurSocket({
      onEvent: (frame) => handleFrame(frame),
      onStatus: (connection, error) =>
        dispatch({ type: 'connection/set', connection, error }),
      onOpen: () => {
        void onSocketOpen();
      },
    });
    socketRef.current = socket;
    socket.connect();
    return () => {
      socket.close();
      socketRef.current = null;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
    // The socket is intentionally created once per signed-in user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  useEffect(() => {
    if (state.connection === 'open') void flushOutbox();
  }, [state.connection, flushOutbox, state.pending]);

  const loadRoom = useCallback(
    async (roomId) => {
      try {
        const [roomResult, historyResult, membersResult] = await Promise.all([
          roomsApi.get(roomId),
          roomsApi.get(roomId).then((result) =>
            result.room.joined
              ? messagesApi.history(roomId, undefined, 50)
              : Promise.resolve({ messages: [], hasMore: false }),
          ),
          roomsApi.members(roomId).catch(() => ({ members: [] })),
        ]);
        const room = roomResult.room;
        dispatch({ type: 'rooms/upsert', room });
        if (room.joined) {
          const previous = stateRef.current.roomData[roomId];
          const highest = historyResult.messages.reduce(
            (max, message) => Math.max(max, message.revision),
            room.revision,
          );
          const snapshotRevision = Math.max(previous?.revision ?? 0, highest);
          dispatch({
            type: 'room/snapshot',
            roomId,
            room,
            messages: historyResult.messages,
            revision: snapshotRevision,
            lastSeq: room.lastSeq,
            hasMore: historyResult.hasMore,
          });
          dispatch({ type: 'members/set', roomId, members: membersResult.members });
          await catchUpFrom(roomId, snapshotRevision);
          if (stateRef.current.connection === 'open') await subscribeRoom(roomId);
        }
      } catch (error) {
        handleError(error);
        dispatch({ type: 'room/error', roomId, error: /** @type {Error} */ (error).message });
      }
    },
    [catchUpFrom, handleError, subscribeRoom],
  );

  const selectRoom = useCallback(
    (roomId) => {
      dispatch({ type: 'room/activate', roomId });
      try {
        localStorage.setItem('murmur.activeRoom', roomId);
      } catch {
        // Ignore storage failures.
      }
      const room = stateRef.current.rooms.find((candidate) => candidate.id === roomId);
      if (room?.joined) void loadRoom(roomId);
    },
    [loadRoom],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rooms = await refreshRooms();
        if (cancelled) return;
        let saved = null;
        try {
          saved = localStorage.getItem('murmur.activeRoom');
        } catch {
          saved = null;
        }
        const target =
          rooms.find((room) => room.id === saved && room.joined) ??
          rooms.find((room) => room.joined) ??
          rooms[0] ??
          null;
        if (target) {
          dispatch({ type: 'room/activate', roomId: target.id });
          if (target.joined) void loadRoom(target.id);
        }
      } catch (error) {
        handleError(error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [handleError, loadRoom, refreshRooms]);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date().toISOString();
      for (const roomId of Object.keys(stateRef.current.roomData)) {
        dispatch({ type: 'typing/prune', roomId, now });
      }
    }, 2_500);
    return () => clearInterval(timer);
  }, []);

  const sendMessage = useCallback(
    (roomId, body) => {
      const text = body.trim();
      if (!text) return;
      const item = {
        clientMessageId: crypto.randomUUID(),
        roomId,
        body: text,
        createdAt: new Date().toISOString(),
        status: 'sending',
        userId: user.id,
        displayName: user.displayName,
        avatarInitials: user.avatarInitials,
      };
      dispatch({ type: 'pending/add', item });
      void flushOutbox();
    },
    [flushOutbox, user.avatarInitials, user.displayName, user.id],
  );

  const editMessage = useCallback(async (roomId, messageId, body) => {
    const socket = socketRef.current;
    if (!socket) throw new SocketError('Not connected.', { code: 'OFFLINE' });
    const ack = await socket.request('message.edit', { roomId, messageId, body });
    const message = ack.data.message;
    dispatch({ type: 'message/ack', roomId, message, revision: message.revision });
    return message;
  }, []);

  const deleteMessage = useCallback(async (roomId, messageId) => {
    const socket = socketRef.current;
    if (!socket) throw new SocketError('Not connected.', { code: 'OFFLINE' });
    const ack = await socket.request('message.delete', { roomId, messageId });
    const message = ack.data.message;
    dispatch({ type: 'message/ack', roomId, message, revision: message.revision });
    return message;
  }, []);

  const retryMessage = useCallback(
    (clientMessageId) => {
      dispatch({ type: 'pending/status', clientMessageId, status: 'sending' });
      void flushOutbox();
    },
    [flushOutbox],
  );

  const discardMessage = useCallback((clientMessageId) => {
    dispatch({ type: 'pending/remove', clientMessageId });
  }, []);

  const loadOlder = useCallback(async (roomId) => {
    const data = stateRef.current.roomData[roomId];
    if (!data || !data.hasMore || data.loadingHistory || data.messages.length === 0) return;
    dispatch({ type: 'history/loading', roomId, loading: true });
    try {
      const result = await messagesApi.history(roomId, data.messages[0].seq, 50);
      dispatch({
        type: 'history/prepend',
        roomId,
        messages: result.messages,
        hasMore: result.hasMore,
      });
    } catch (error) {
      dispatch({ type: 'history/loading', roomId, loading: false });
      handleError(error);
    }
  }, [handleError]);

  const revealMessage = useCallback(async (roomId, messageId, seq) => {
    const loaded = stateRef.current.roomData[roomId]?.messages.some(
      (message) => message.id === messageId,
    );
    if (loaded) return;
    const result = await messagesApi.history(roomId, seq + 1, 50);
    dispatch({
      type: 'history/prepend',
      roomId,
      messages: result.messages,
      hasMore: true,
    });
  }, []);

  const markRead = useCallback((roomId, seq) => {
    dispatch({ type: 'room/read', roomId });
    const socket = socketRef.current;
    if (socket && seq > 0) {
      socket.request('read.update', { roomId, seq }).catch(() => {});
    }
  }, []);

  const sendTyping = useCallback((roomId, typing) => {
    const socket = socketRef.current;
    if (!socket) return;
    socket
      .request(typing ? 'typing.start' : 'typing.stop', { roomId })
      .catch(() => {});
  }, []);

  const searchRoom = useCallback(
    async (roomId, query) => {
      const text = query.trim();
      if (text.length < 2) return;
      dispatch({ type: 'search/loading', roomId, loading: true });
      try {
        const result = await messagesApi.search(roomId, text);
        dispatch({ type: 'search/set', roomId, results: result.messages });
      } catch (error) {
        dispatch({ type: 'search/set', roomId, results: [] });
        handleError(error);
      }
    },
    [handleError],
  );

  const clearSearch = useCallback((roomId) => {
    dispatch({ type: 'search/clear', roomId });
  }, []);

  const createRoom = useCallback(
    async (input) => {
      const result = await roomsApi.create(input);
      dispatch({ type: 'rooms/upsert', room: result.room });
      selectRoom(result.room.id);
      await subscribeRoom(result.room.id);
      return result.room;
    },
    [selectRoom, subscribeRoom],
  );

  const joinRoom = useCallback(
    async (roomId) => {
      const result = await roomsApi.join(roomId);
      dispatch({ type: 'rooms/upsert', room: result.room });
      selectRoom(roomId);
      await subscribeRoom(roomId);
      return result.room;
    },
    [selectRoom, subscribeRoom],
  );

  const leaveRoom = useCallback(
    async (roomId) => {
      await roomsApi.leave(roomId);
      dispatch({ type: 'rooms/remove', roomId });
      try {
        localStorage.removeItem('murmur.activeRoom');
      } catch {
        // Ignore.
      }
      const next = stateRef.current.rooms.find((room) => room.id !== roomId && room.joined);
      if (next) selectRoom(next.id);
      addToast('You left the room.', 'info');
    },
    [addToast, selectRoom],
  );

  const updateRoom = useCallback(
    async (roomId, input) => {
      const result = await roomsApi.update(roomId, input);
      dispatch({ type: 'rooms/upsert', room: result.room });
      addToast('Room settings updated.', 'success');
      return result.room;
    },
    [addToast],
  );

  const acceptInvite = useCallback(
    async (token) => {
      const result = await roomsApi.acceptInvite(token);
      dispatch({ type: 'rooms/upsert', room: result.room });
      selectRoom(result.room.id);
      await subscribeRoom(result.room.id);
      addToast(`Welcome to ${result.room.name}.`, 'success');
      return result.room;
    },
    [addToast, selectRoom, subscribeRoom],
  );

  const removeMember = useCallback(
    async (roomId, userId) => {
      await roomsApi.removeMember(roomId, userId);
      addToast('Member removed.', 'success');
      await refreshMembers(roomId);
    },
    [addToast, refreshMembers],
  );

  const setRole = useCallback(
    async (roomId, userId, role) => {
      await roomsApi.setRole(roomId, userId, role);
      addToast(role === 'moderator' ? 'Moderator added.' : 'Member role updated.', 'success');
      await refreshMembers(roomId);
    },
    [addToast, refreshMembers],
  );

  const createInvite = useCallback(
    async (roomId, expiresInMinutes) => roomsApi.invite(roomId, expiresInMinutes),
    [],
  );

  const updateProfile = useCallback(
    async (displayName) => {
      const result = await authApi.updateProfile({ displayName });
      onUserUpdate(result.user);
      addToast('Profile updated.', 'success');
    },
    [addToast, onUserUpdate],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setCsrfToken(null);
      onLogout();
    }
  }, [onLogout]);

  const activeRoom = useMemo(
    () => state.rooms.find((room) => room.id === state.activeRoomId) ?? null,
    [state.activeRoomId, state.rooms],
  );
  const activeData = state.activeRoomId
    ? state.roomData[state.activeRoomId] ?? null
    : null;

  const messages = useMemo(
    () =>
      visibleMessages(state, state.activeRoomId, (item, index) =>
        pendingMessage(item, index),
      ),
    [state],
  );

  const value = useMemo(
    () => ({
      user,
      state,
      activeRoom,
      activeData,
      messages,
      toasts,
      addToast,
      dismissToast,
      actions: {
        selectRoom,
        sendMessage,
        retryMessage,
        discardMessage,
        editMessage,
        deleteMessage,
        loadOlder,
        revealMessage,
        markRead,
        sendTyping,
        searchRoom,
        clearSearch,
        createRoom,
        joinRoom,
        leaveRoom,
        updateRoom,
        acceptInvite,
        removeMember,
        setRole,
        createInvite,
        updateProfile,
        logout,
        refreshRooms,
        refreshMembers,
        resyncRoom,
      },
    }),
    [
      acceptInvite,
      activeData,
      activeRoom,
      addToast,
      clearSearch,
      createInvite,
      createRoom,
      dismissToast,
      editMessage,
      deleteMessage,
      joinRoom,
      leaveRoom,
      loadOlder,
      logout,
      revealMessage,
      markRead,
      messages,
      refreshMembers,
      refreshRooms,
      removeMember,
      resyncRoom,
      retryMessage,
      discardMessage,
      searchRoom,
      selectRoom,
      sendMessage,
      sendTyping,
      setRole,
      state,
      toasts,
      updateProfile,
      updateRoom,
      user,
    ],
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}
