import {
  IconDoor,
  IconEdit,
  IconLink,
  IconLock,
  IconMenu,
  IconSearch,
  IconUsers,
} from './Icons.jsx';

/**
 * @param {{
 *   room: any,
 *   onlineCount: number,
 *   memberCount: number,
 *   onToggleMembers: () => void,
 *   onToggleSearch: () => void,
 *   searchOpen: boolean,
 *   onInvite: () => void,
 *   onEditRoom: () => void,
 *   onLeave: () => void,
 *   onOpenSidebar: () => void,
 *   canModerate: boolean,
 * }} props
 */
export function RoomHeader(props) {
  const {
    room,
    onlineCount,
    memberCount,
    onToggleMembers,
    onToggleSearch,
    searchOpen,
    onInvite,
    onEditRoom,
    onLeave,
    onOpenSidebar,
    canModerate,
  } = props;

  return (
    <header className={`room-header room-tone-${room.colorKey}`}>
      <button
        type="button"
        className="icon-button mobile-only"
        onClick={onOpenSidebar}
        aria-label="Open rooms"
      >
        <IconMenu />
      </button>
      <div className="room-identity">
        <span className="room-monogram room-monogram-large" aria-hidden="true">
          {room.name.slice(0, 1).toUpperCase()}
        </span>
        <div>
          <h1 className="room-title">
            {room.name}
            {room.visibility === 'private' ? (
              <IconLock size={15} className="room-title-icon" aria-label="Private room" />
            ) : null}
          </h1>
          <p className="room-subtitle">
            <span className="online-count">
              <span className="presence-dot" aria-hidden="true" />
              {onlineCount} online
            </span>
            <span aria-hidden="true"> · </span>
            <span>{memberCount} members</span>
            {room.description ? (
              <>
                <span className="room-subtitle-divider" aria-hidden="true">
                  ·
                </span>
                <span className="room-description">{room.description}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>
      <div className="room-header-actions">
        <button
          type="button"
          className="icon-button"
          onClick={onToggleSearch}
          aria-label={searchOpen ? 'Close search' : 'Search this room'}
          aria-expanded={searchOpen}
          title="Search this room"
        >
          <IconSearch />
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={onToggleMembers}
          aria-label="Show members"
          title="Members"
        >
          <IconUsers />
        </button>
        {canModerate ? (
          <button
            type="button"
            className="icon-button"
            onClick={onInvite}
            aria-label="Create invite link"
            title="Invite people"
          >
            <IconLink />
          </button>
        ) : null}
        {room.role === 'owner' ? (
          <button
            type="button"
            className="icon-button"
            onClick={onEditRoom}
            aria-label="Room settings"
            title="Room settings"
          >
            <IconEdit />
          </button>
        ) : null}
        <button
          type="button"
          className="icon-button"
          onClick={onLeave}
          aria-label="Leave this room"
          title="Leave room"
        >
          <IconDoor />
        </button>
      </div>
    </header>
  );
}
