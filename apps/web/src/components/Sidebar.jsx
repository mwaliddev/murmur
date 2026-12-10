import { useMemo } from 'react';
import {
  IconGlobe,
  IconLock,
  IconLogout,
  IconMoon,
  IconPlus,
  IconSearch,
  IconSettings,
  IconSun,
} from './Icons.jsx';
import { relativeTime } from '../lib/time.js';

/**
 * @param {{
 *   rooms: any[],
 *   activeRoomId: string | null,
 *   onSelect: (roomId: string) => void,
 *   onCreate: () => void,
 *   onSettings: () => void,
 *   onLogout: () => void,
 *   theme: 'light' | 'dark',
 *   onToggleTheme: () => void,
 *   user: any,
 *   onCloseMobile?: () => void,
 * }} props
 */
export function Sidebar(props) {
  const {
    rooms,
    activeRoomId,
    onSelect,
    onCreate,
    onSettings,
    onLogout,
    theme,
    onToggleTheme,
    user,
    onCloseMobile,
  } = props;

  const joined = useMemo(() => rooms.filter((room) => room.joined), [rooms]);
  const discover = useMemo(() => rooms.filter((room) => !room.joined), [rooms]);
  const totalUnread = joined.reduce((sum, room) => sum + (room.unreadCount ?? 0), 0);

  /** @param {any} room */
  function select(room) {
    onSelect(room.id);
    onCloseMobile?.();
  }

  return (
    <aside className="sidebar" aria-label="Rooms">
      <div className="sidebar-top">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            m
          </span>
          <span>murmur</span>
          {totalUnread > 0 ? (
            <span className="sr-only">{totalUnread} unread messages across rooms</span>
          ) : null}
        </div>
        <button
          type="button"
          className="icon-button sidebar-create"
          onClick={onCreate}
          aria-label="Create a room"
          title="Create a room"
        >
          <IconPlus />
        </button>
      </div>

      <div className="sidebar-scroll">
        <section aria-labelledby="joined-heading" className="room-section">
          <div className="section-heading">
            <h2 id="joined-heading">Your rooms</h2>
            <span className="count">{joined.length}</span>
          </div>
          {joined.length === 0 ? (
            <div className="sidebar-empty">
              <p>No rooms yet.</p>
              <button type="button" className="text-button" onClick={onCreate}>
                Create the first one
              </button>
            </div>
          ) : (
            <ul className="room-list">
              {joined.map((room) => (
                <li key={room.id}>
                  <button
                    type="button"
                    className={`room-row room-tone-${room.colorKey} ${
                      room.id === activeRoomId ? 'is-active' : ''
                    }`}
                    onClick={() => select(room)}
                    aria-current={room.id === activeRoomId ? 'page' : undefined}
                  >
                    <span className="room-rail" aria-hidden="true" />
                    <span className="room-monogram" aria-hidden="true">
                      {room.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="room-copy">
                      <span className="room-name-line">
                        <span className="room-name">{room.name}</span>
                        {room.visibility === 'private' ? (
                          <IconLock size={13} className="room-privacy" />
                        ) : null}
                      </span>
                      <span className="room-meta">
                        {room.onlineCount > 0 ? (
                          <span className="online-count">
                            <span className="presence-dot" aria-hidden="true" />
                            {room.onlineCount} online
                          </span>
                        ) : (
                          <span>{room.memberCount} member{room.memberCount === 1 ? '' : 's'}</span>
                        )}
                        {room.lastMessageAt ? (
                          <span aria-hidden="true"> · {relativeTime(room.lastMessageAt)}</span>
                        ) : null}
                      </span>
                    </span>
                    {room.unreadCount > 0 ? (
                      <span className="unread-badge" aria-label={`${room.unreadCount} unread`}>
                        {room.unreadCount > 99 ? '99+' : room.unreadCount}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {discover.length > 0 ? (
          <section aria-labelledby="discover-heading" className="room-section">
            <div className="section-heading">
              <h2 id="discover-heading">Discover</h2>
              <IconSearch size={14} />
            </div>
            <ul className="room-list">
              {discover.map((room) => (
                <li key={room.id}>
                  <button
                    type="button"
                    className={`room-row room-tone-${room.colorKey} ${
                      room.id === activeRoomId ? 'is-active' : ''
                    }`}
                    onClick={() => select(room)}
                    aria-current={room.id === activeRoomId ? 'page' : undefined}
                  >
                    <span className="room-rail" aria-hidden="true" />
                    <span className="room-monogram" aria-hidden="true">
                      {room.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="room-copy">
                      <span className="room-name-line">
                        <span className="room-name">{room.name}</span>
                        <IconGlobe size={13} className="room-privacy" />
                      </span>
                      <span className="room-meta">
                        {room.memberCount} member{room.memberCount === 1 ? '' : 's'} · public
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <div className="sidebar-footer">
        <div className="profile-row">
          <span className="avatar avatar-self" aria-hidden="true">
            {user.avatarInitials}
          </span>
          <span className="profile-copy">
            <span className="profile-name">{user.displayName}</span>
            <span className="profile-email">{user.email}</span>
          </span>
        </div>
        <div className="sidebar-actions">
          <button
            type="button"
            className="icon-button"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <IconSun /> : <IconMoon />}
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={onSettings}
            aria-label="Profile settings"
            title="Profile settings"
          >
            <IconSettings />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={onLogout}
            aria-label="Sign out"
            title="Sign out"
          >
            <IconLogout />
          </button>
        </div>
      </div>
    </aside>
  );
}
