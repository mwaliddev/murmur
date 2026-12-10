import { ROLE_RANK } from '@murmur/shared';
import { IconCrown, IconShield, IconTrash, IconUsers } from './Icons.jsx';

/**
 * @param {{
 *   room: any,
 *   members: any[],
 *   onlineUserIds: string[],
 *   currentUserId: string,
 *   onClose: () => void,
 *   onRemove: (userId: string) => Promise<void>,
 *   onRole: (userId: string, role: string) => Promise<void>,
 * }} props
 */
export function MembersPanel(props) {
  const { room, members, onlineUserIds, currentUserId, onClose, onRemove, onRole } = props;
  const currentMember = members.find((member) => member.id === currentUserId);
  const currentRank = currentMember ? ROLE_RANK[currentMember.role] : -1;
  const online = new Set(onlineUserIds);

  return (
    <aside className="members-panel" aria-label="Room members">
      <div className="members-heading">
        <div>
          <h2>
            <IconUsers size={16} /> Members
          </h2>
          <p>{members.length} in {room.name}</p>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close members">
          ×
        </button>
      </div>
      <ul className="member-list">
        {members.map((member) => {
          const isOnline = online.has(member.id);
          const targetRank = ROLE_RANK[member.role];
          const canRemove = currentRank >= ROLE_RANK.moderator && currentRank > targetRank;
          const canChangeRole =
            currentMember?.role === 'owner' && member.role !== 'owner' && member.id !== currentUserId;
          return (
            <li key={member.id} className="member-row">
              <span className="avatar member-avatar" aria-hidden="true">
                {member.avatarInitials}
              </span>
              <span className="member-copy">
                <span className="member-name">
                  {member.displayName}
                  {member.id === currentUserId ? <span className="you-label">you</span> : null}
                </span>
                <span className="member-role">
                  <span
                    className={`presence-dot ${isOnline ? 'is-online' : 'is-offline'}`}
                    aria-hidden="true"
                  />
                  {isOnline ? 'Online' : 'Offline'}
                  <span aria-hidden="true"> · </span>
                  {member.role === 'owner' ? (
                    <span className="role-label owner">
                      <IconCrown size={12} /> Owner
                    </span>
                  ) : member.role === 'moderator' ? (
                    <span className="role-label moderator">
                      <IconShield size={12} /> Moderator
                    </span>
                  ) : (
                    'Member'
                  )}
                </span>
              </span>
              {canRemove || canChangeRole ? (
                <span className="member-actions">
                  {canChangeRole ? (
                    <select
                      className="role-select"
                      value={member.role}
                      aria-label={`Role for ${member.displayName}`}
                      onChange={(event) => void onRole(member.id, event.target.value)}
                    >
                      <option value="member">Member</option>
                      <option value="moderator">Moderator</option>
                    </select>
                  ) : null}
                  {canRemove ? (
                    <button
                      type="button"
                      className="icon-button danger"
                      aria-label={`Remove ${member.displayName}`}
                      title="Remove member"
                      onClick={() => {
                        if (window.confirm(`Remove ${member.displayName} from ${room.name}?`)) {
                          void onRemove(member.id);
                        }
                      }}
                    >
                      <IconTrash size={14} />
                    </button>
                  ) : null}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
