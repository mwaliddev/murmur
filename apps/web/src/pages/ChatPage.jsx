import { useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '../context/ChatContext.jsx';
import { Sidebar } from '../components/Sidebar.jsx';
import { RoomHeader } from '../components/RoomHeader.jsx';
import { MessageList } from '../components/MessageList.jsx';
import { Composer } from '../components/Composer.jsx';
import { MembersPanel } from '../components/MembersPanel.jsx';
import { SearchPanel } from '../components/SearchPanel.jsx';
import { RoomModal } from '../components/RoomModal.jsx';
import { InviteModal } from '../components/InviteModal.jsx';
import { ProfileModal } from '../components/ProfileModal.jsx';
import { InviteGate } from '../components/InviteGate.jsx';
import { IconAlert, IconClose, IconGlobe, IconLock, IconPlus } from '../components/Icons.jsx';
import { roomsApi } from '../lib/api.js';
import { ROLE_RANK } from '@murmur/shared';

/**
 * @param {{
 *   user: any,
 *   theme: 'light' | 'dark',
 *   onToggleTheme: () => void,
 *   inviteToken: string | null,
 *   onInviteHandled: () => void,
 * }} props
 */
export function ChatPage({
  user,
  theme,
  onToggleTheme,
  inviteToken,
  onInviteHandled,
}) {
  const { state, activeRoom, activeData, messages, toasts, dismissToast, addToast, actions } = useChat();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [modal, setModal] = useState(/** @type {null | 'create' | 'edit' | 'invite' | 'profile'} */ (null));
  const [atBottom, setAtBottom] = useState(true);
  const [focusMessageId, setFocusMessageId] = useState(/** @type {string | null} */ (null));
  const [announcement, setAnnouncement] = useState('');
  const [invite, setInvite] = useState(/** @type {any | null} */ (null));
  const [inviteError, setInviteError] = useState('');
  const [inviteLoading, setInviteLoading] = useState(Boolean(inviteToken));
  const [inviteDismissed, setInviteDismissed] = useState(false);
  const announcedRef = useRef({ id: null, lastAt: 0, pending: 0, timer: null });
  const previousRoomRef = useRef(/** @type {string | null} */ (null));

  const canModerate = activeRoom?.role
    ? ROLE_RANK[activeRoom.role] >= ROLE_RANK.moderator
    : false;
  const currentUserId = user.id;
  const lastConfirmed = activeData?.messages?.[activeData.messages.length - 1] ?? null;

  useEffect(() => {
    if (!inviteToken) return;
    let cancelled = false;
    setInviteLoading(true);
    roomsApi
      .inviteInfo(inviteToken)
      .then((data) => {
        if (!cancelled) {
          setInvite(data.invite);
          setInviteError('');
        }
      })
      .catch((error) => {
        if (!cancelled) setInviteError(/** @type {Error} */ (error).message);
      })
      .finally(() => {
        if (!cancelled) setInviteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  const lastConfirmedSeq = lastConfirmed?.seq ?? null;

  useEffect(() => {
    if (!activeRoom?.joined || lastConfirmedSeq === null || !atBottom) return;
    if (document.visibilityState !== 'visible') return;
    actions.markRead(activeRoom.id, lastConfirmedSeq);
  }, [actions, activeRoom?.id, activeRoom?.joined, lastConfirmedSeq, atBottom]);

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === 'visible' && activeRoom?.joined && lastConfirmedSeq !== null && atBottom) {
        actions.markRead(activeRoom.id, lastConfirmedSeq);
      }
    }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [actions, activeRoom?.id, activeRoom?.joined, lastConfirmedSeq, atBottom]);

  useEffect(() => {
    if (activeRoom?.id !== previousRoomRef.current) {
      previousRoomRef.current = activeRoom?.id ?? null;
      announcedRef.current.id = null;
      return;
    }
    if (!lastConfirmed || lastConfirmed.sender.id === user.id) return;
    if (announcedRef.current.id === lastConfirmed.id) return;
    announcedRef.current.id = lastConfirmed.id;
    const fresh = Date.now() - Date.parse(lastConfirmed.createdAt) < 20_000;
    if (!fresh) return;
    const label = `${lastConfirmed.sender.displayName}: ${lastConfirmed.body.slice(0, 140)}`;
    const now = Date.now();
    if (now - announcedRef.current.lastAt > 2_500) {
      announcedRef.current.lastAt = now;
      setAnnouncement(label);
    } else {
      announcedRef.current.pending += 1;
      if (!announcedRef.current.timer) {
        announcedRef.current.timer = setTimeout(() => {
          announcedRef.current.lastAt = Date.now();
          announcedRef.current.timer = null;
          setAnnouncement(
            announcedRef.current.pending > 1
              ? `${announcedRef.current.pending} new messages in ${activeRoom?.name}.`
              : label,
          );
          announcedRef.current.pending = 0;
        }, 2_500);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastConfirmed?.id, activeRoom?.id, user.id]);

  const typingLabel = useMemo(() => {
    const typers = Object.values(activeData?.typing ?? {}).map(
      (entry) => /** @type {{ displayName: string }} */ (entry).displayName,
    );
    if (typers.length === 0) return null;
    if (typers.length === 1) return `${typers[0]} is typing…`;
    if (typers.length === 2) return `${typers[0]} and ${typers[1]} are typing…`;
    return `${typers.length} people are typing…`;
  }, [activeData?.typing]);

  async function handleJoin() {
    if (!activeRoom) return;
    try {
      await actions.joinRoom(activeRoom.id);
    } catch (error) {
      addToast(/** @type {Error} */ (error).message, 'error');
    }
  }

  async function handleLeave() {
    if (!activeRoom) return;
    if (!window.confirm(`Leave ${activeRoom.name}?`)) return;
    try {
      await actions.leaveRoom(activeRoom.id);
      setMembersOpen(false);
    } catch (error) {
      addToast(/** @type {Error} */ (error).message, 'error');
    }
  }

  async function handleSearchResult(message) {
    setSearchOpen(false);
    try {
      await actions.revealMessage(activeRoom.id, message.id, message.seq);
      setFocusMessageId(message.id);
    } catch (error) {
      addToast(/** @type {Error} */ (error).message, 'error');
    }
  }

  async function acceptInvite() {
    if (!inviteToken) return;
    await actions.acceptInvite(inviteToken);
    setInviteDismissed(true);
    window.history.replaceState({}, '', '/');
    onInviteHandled();
  }

  if (inviteToken && !inviteDismissed) {
    return (
      <InviteGate
        invite={invite}
        loading={inviteLoading}
        error={inviteError}
        onAccept={acceptInvite}
        onDecline={() => {
          setInviteDismissed(true);
          window.history.replaceState({}, '', '/');
          onInviteHandled();
        }}
      />
    );
  }

  return (
    <div className={`app-shell ${activeRoom ? `room-tone-${activeRoom.colorKey}` : ''}`}>
      <a href="#message-region" className="skip-link">
        Skip to messages
      </a>
      <div
        className={`sidebar-scrim ${sidebarOpen ? 'is-open' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />
      <div className={`sidebar-slot ${sidebarOpen ? 'is-open' : ''}`}>
        <Sidebar
          rooms={state.rooms}
          activeRoomId={state.activeRoomId}
          onSelect={actions.selectRoom}
          onCreate={() => setModal('create')}
          onSettings={() => setModal('profile')}
          onLogout={actions.logout}
          theme={theme}
          onToggleTheme={onToggleTheme}
          user={user}
          onCloseMobile={() => setSidebarOpen(false)}
        />
      </div>

      <main className="chat-shell" id="message-region">
        {state.connection !== 'open' ? (
          <div
            className={`connection-banner ${state.connection === 'closed' ? 'is-closed' : ''}`}
            role="status"
          >
            <span className="connection-dot" aria-hidden="true" />
            {state.connection === 'closed'
              ? state.connectionError ?? 'Connection closed. Refresh to reconnect.'
              : state.connection === 'connecting'
                ? 'Connecting to live messages…'
                : 'Reconnecting… messages you send are queued.'}
          </div>
        ) : null}

        {activeRoom ? (
          <RoomHeader
            room={activeRoom}
            onlineCount={activeData?.onlineUserIds.length ?? activeRoom.onlineCount ?? 0}
            memberCount={activeData?.members.length || activeRoom.memberCount || 0}
            onToggleMembers={() => setMembersOpen((open) => !open)}
            onToggleSearch={() => {
              setSearchOpen((open) => !open);
              setSearchQuery('');
            }}
            searchOpen={searchOpen}
            onInvite={() => setModal('invite')}
            onEditRoom={() => setModal('edit')}
            onLeave={handleLeave}
            onOpenSidebar={() => setSidebarOpen(true)}
            canModerate={canModerate}
          />
        ) : (
          <header className="room-header room-header-empty">
            <button
              type="button"
              className="icon-button mobile-only"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open rooms"
            >
              ☰
            </button>
            <div>
              <p className="eyebrow">Murmur</p>
              <h1 className="room-title">Pick a room</h1>
            </div>
          </header>
        )}

        {searchOpen && activeRoom ? (
          <SearchPanel
            query={searchQuery}
            onQueryChange={setSearchQuery}
            onSubmit={() => actions.searchRoom(activeRoom.id, searchQuery)}
            results={activeData?.search ?? null}
            loading={activeData?.searchLoading ?? false}
            onClose={() => setSearchOpen(false)}
            onSelect={handleSearchResult}
            roomName={activeRoom.name}
          />
        ) : null}

        <div className="chat-body">
          <section className="conversation" aria-label={activeRoom ? `Conversation in ${activeRoom.name}` : 'Conversation'}>
            {!activeRoom ? (
              <div className="room-empty room-empty-large">
                <span className="empty-mark" aria-hidden="true">
                  #
                </span>
                <h2>No room selected</h2>
                <p>Choose a room from the sidebar, or create one with its own colour identity.</p>
                <button type="button" className="button button-primary" onClick={() => setModal('create')}>
                  <IconPlus size={16} /> Create a room
                </button>
              </div>
            ) : !activeRoom.joined ? (
              <div className="room-empty room-empty-large">
                <span className={`empty-mark room-tone-${activeRoom.colorKey}`} aria-hidden="true">
                  {activeRoom.name.slice(0, 1).toUpperCase()}
                </span>
                <p className="eyebrow">Public room</p>
                <h2>{activeRoom.name}</h2>
                <p>{activeRoom.description || 'Join to read the conversation and send a message.'}</p>
                <p className="join-meta">
                  {activeRoom.visibility === 'private' ? <IconLock size={14} /> : <IconGlobe size={14} />}
                  {activeRoom.memberCount} member{activeRoom.memberCount === 1 ? '' : 's'}
                </p>
                <button type="button" className="button button-primary" onClick={handleJoin}>
                  Join {activeRoom.name}
                </button>
              </div>
            ) : (
              <>
                <MessageList
                  messages={messages}
                  room={activeRoom}
                  currentUserId={currentUserId}
                  canModerate={canModerate}
                  historyLoaded={activeData?.historyLoaded ?? false}
                  hasMore={activeData?.hasMore ?? false}
                  loadingHistory={activeData?.loadingHistory ?? false}
                  onLoadOlder={() => actions.loadOlder(activeRoom.id)}
                  onEdit={async (messageId, body) => {
                    try {
                      await actions.editMessage(activeRoom.id, messageId, body);
                    } catch (error) {
                      addToast(/** @type {Error} */ (error).message, 'error');
                    }
                  }}
                  onDelete={async (messageId) => {
                    try {
                      await actions.deleteMessage(activeRoom.id, messageId);
                    } catch (error) {
                      addToast(/** @type {Error} */ (error).message, 'error');
                    }
                  }}
                  onRetry={actions.retryMessage}
                  onDiscard={actions.discardMessage}
                  onAtBottomChange={setAtBottom}
                  typingLabel={typingLabel}
                  focusMessageId={focusMessageId}
                  onFocusConsumed={() => setFocusMessageId(null)}
                />
                <Composer
                  room={activeRoom}
                  connection={state.connection}
                  onSend={(body) => actions.sendMessage(activeRoom.id, body)}
                  onTyping={(typing) => actions.sendTyping(activeRoom.id, typing)}
                />
              </>
            )}
          </section>

          {membersOpen && activeRoom?.joined ? (
            <MembersPanel
              room={activeRoom}
              members={activeData?.members ?? []}
              onlineUserIds={activeData?.onlineUserIds ?? []}
              currentUserId={currentUserId}
              onClose={() => setMembersOpen(false)}
              onRemove={async (userId) => {
                try {
                  await actions.removeMember(activeRoom.id, userId);
                } catch (error) {
                  addToast(/** @type {Error} */ (error).message, 'error');
                }
              }}
              onRole={async (userId, role) => {
                try {
                  await actions.setRole(activeRoom.id, userId, role);
                } catch (error) {
                  addToast(/** @type {Error} */ (error).message, 'error');
                }
              }}
            />
          ) : null}
        </div>
      </main>

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <div className="toast-stack" aria-live="polite" aria-atomic="false">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.tone}`} role="status">
            {toast.tone === 'error' ? <IconAlert size={16} /> : null}
            <span>{toast.message}</span>
            <button
              type="button"
              className="icon-button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
            >
              <IconClose size={14} />
            </button>
          </div>
        ))}
      </div>

      {modal === 'create' ? (
        <RoomModal
          onClose={() => setModal(null)}
          onSubmit={async (input) => {
            try {
              await actions.createRoom(input);
            } catch (error) {
              throw new Error(/** @type {Error} */ (error).message);
            }
          }}
        />
      ) : null}
      {modal === 'edit' && activeRoom ? (
        <RoomModal
          room={activeRoom}
          onClose={() => setModal(null)}
          onSubmit={async (input) => {
            try {
              await actions.updateRoom(activeRoom.id, input);
            } catch (error) {
              throw new Error(/** @type {Error} */ (error).message);
            }
          }}
        />
      ) : null}
      {modal === 'invite' && activeRoom ? (
        <InviteModal
          room={activeRoom}
          onClose={() => setModal(null)}
          onCreate={(minutes) => actions.createInvite(activeRoom.id, minutes)}
        />
      ) : null}
      {modal === 'profile' ? (
        <ProfileModal
          user={user}
          onClose={() => setModal(null)}
          onSave={async (displayName) => {
            try {
              await actions.updateProfile(displayName);
            } catch (error) {
              throw new Error(/** @type {Error} */ (error).message);
            }
          }}
          onLogout={actions.logout}
        />
      ) : null}
    </div>
  );
}
