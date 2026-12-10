import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { linkifySegments, ROOM_COLOR_KEYS } from '@murmur/shared';
import { formatClock, formatDateTime, formatDay, isToday, sameDay } from '../lib/time.js';
import { IconAlert, IconArrowDown, IconCheck, IconEdit, IconTrash } from './Icons.jsx';

/** @param {string} userId */
function senderTone(userId) {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return ROOM_COLOR_KEYS[hash % ROOM_COLOR_KEYS.length];
}

/**
 * @param {{ body: string }} props
 */
function MessageBody({ body }) {
  const segments = linkifySegments(body);
  return (
    <span className="message-body">
      {segments.map((segment, index) =>
        segment.type === 'link' ? (
          <a
            key={index}
            href={segment.value}
            target="_blank"
            rel="noopener noreferrer nofollow"
            onClick={(event) => event.stopPropagation()}
          >
            {segment.value}
          </a>
        ) : (
          <span key={index}>{segment.value}</span>
        ),
      )}
    </span>
  );
}

/**
 * @param {{
 *   messages: any[],
 *   room: any,
 *   currentUserId: string,
 *   canModerate: boolean,
 *   historyLoaded: boolean,
 *   hasMore: boolean,
 *   loadingHistory: boolean,
 *   onLoadOlder: () => Promise<void>,
 *   onEdit: (messageId: string, body: string) => Promise<void>,
 *   onDelete: (messageId: string) => Promise<void>,
 *   onRetry: (clientMessageId: string) => void,
 *   onDiscard: (clientMessageId: string) => void,
 *   onAtBottomChange: (value: boolean) => void,
 *   typingLabel: string | null,
 *   focusMessageId?: string | null,
 *   onFocusConsumed?: () => void,
 * }} props
 */
export function MessageList(props) {
  const {
    messages,
    room,
    currentUserId,
    canModerate,
    historyLoaded,
    hasMore,
    loadingHistory,
    onLoadOlder,
    onEdit,
    onDelete,
    onRetry,
    onDiscard,
    onAtBottomChange,
    typingLabel,
    focusMessageId,
    onFocusConsumed,
  } = props;

  const listRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const bottomRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [atBottom, setAtBottom] = useState(true);
  const [editingId, setEditingId] = useState(/** @type {string | null} */ (null));
  const [editBody, setEditBody] = useState('');
  const [confirmingId, setConfirmingId] = useState(/** @type {string | null} */ (null));
  const previousRoomRef = useRef(room?.id);
  const previousLastRef = useRef(0);
  const atBottomRef = useRef(true);

  const lastMessage = messages[messages.length - 1];
  const lastSeq = lastMessage?.seq ?? 0;

  /** @param {ScrollBehavior} [behavior] */
  function scrollToBottom(behavior = 'auto') {
    const node = listRef.current;
    if (!node) return;
    node.scrollTo({ top: node.scrollHeight, behavior });
    setAtBottom(true);
    atBottomRef.current = true;
    onAtBottomChange(true);
  }

  function updateAtBottom() {
    const node = listRef.current;
    if (!node) return;
    const next = node.scrollHeight - node.scrollTop - node.clientHeight < 90;
    if (next !== atBottomRef.current) {
      atBottomRef.current = next;
      setAtBottom(next);
      onAtBottomChange(next);
    }
  }

  useLayoutEffect(() => {
    if (previousRoomRef.current !== room?.id) {
      previousRoomRef.current = room?.id;
      previousLastRef.current = 0;
      requestAnimationFrame(() => scrollToBottom('auto'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.id]);

  useEffect(() => {
    if (!historyLoaded) return;
    if (previousLastRef.current === 0) {
      requestAnimationFrame(() => scrollToBottom('auto'));
      previousLastRef.current = lastSeq;
      return;
    }
    if (lastSeq <= previousLastRef.current) {
      previousLastRef.current = lastSeq;
      return;
    }
    const self = lastMessage?.sender?.id === currentUserId;
    if (atBottomRef.current || self) {
      requestAnimationFrame(() => scrollToBottom(self ? 'smooth' : 'auto'));
    }
    previousLastRef.current = lastSeq;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastSeq, historyLoaded, currentUserId]);

  useEffect(() => {
    if (!focusMessageId) return;
    const node = listRef.current?.querySelector(`[data-message-id="${CSS.escape(focusMessageId)}"]`);
    if (node) {
      node.scrollIntoView({ block: 'center', behavior: 'smooth' });
      node.classList.add('is-flash');
      window.setTimeout(() => node.classList.remove('is-flash'), 1800);
      onFocusConsumed?.();
    } else {
      onFocusConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMessageId]);

  async function loadOlder() {
    const node = listRef.current;
    if (!node) return;
    const beforeHeight = node.scrollHeight;
    const beforeTop = node.scrollTop;
    await onLoadOlder();
    requestAnimationFrame(() => {
      node.scrollTop = beforeTop + (node.scrollHeight - beforeHeight);
    });
  }

  /**
   * @param {any} message
   * @param {number} index
   */
  function startsDayGroup(message, index) {
    if (index === 0) return true;
    return !sameDay(messages[index - 1].createdAt, message.createdAt);
  }

  /**
   * @param {any} message
   * @param {number} index
   */
  function startsSenderGroup(message, index) {
    if (startsDayGroup(message, index)) return true;
    const previous = messages[index - 1];
    if (!previous || previous.pending || message.pending) return true;
    if (previous.sender.id !== message.sender.id) return true;
    return Date.parse(message.createdAt) - Date.parse(previous.createdAt) > 5 * 60_000;
  }

  if (!historyLoaded && messages.length === 0) {
    return (
      <div className="message-scroll" aria-busy="true" aria-label="Loading messages">
        <div className="message-skeleton">
          <span className="skeleton skeleton-avatar" />
          <span className="skeleton skeleton-line" />
          <span className="skeleton skeleton-line short" />
          <span className="skeleton skeleton-line" />
        </div>
      </div>
    );
  }

  return (
    <div className="message-area">
      <div
        className="message-scroll"
        ref={listRef}
        onScroll={updateAtBottom}
        tabIndex={-1}
        aria-label={`Messages in ${room?.name ?? 'room'}`}
      >
        {hasMore ? (
          <div className="history-more">
            <button type="button" className="text-button" onClick={loadOlder} disabled={loadingHistory}>
              {loadingHistory ? 'Loading…' : 'Load earlier messages'}
            </button>
          </div>
        ) : historyLoaded && messages.length > 0 ? (
          <p className="history-start">This is the beginning of {room?.name}.</p>
        ) : null}

        {messages.length === 0 ? (
          <div className="room-empty">
            <span className={`empty-mark room-tone-${room?.colorKey ?? 'indigo'}`} aria-hidden="true">
              {room?.name?.slice(0, 1).toUpperCase()}
            </span>
            <h2>No messages yet</h2>
            <p>Be the first to say something. Everyone in {room?.name} will see it live.</p>
          </div>
        ) : (
          <ol className="message-list" aria-label="Message history">
            {messages.map((message, index) => {
              const showDay = startsDayGroup(message, index);
              const showSender = startsSenderGroup(message, index);
              const isMine = message.sender.id === currentUserId;
              const canEdit = isMine && !message.pending && !message.deletedAt;
              const canDelete =
                !message.pending && !message.deletedAt && (isMine || canModerate);
              const date = new Date(message.createdAt);
              return (
                <li
                  key={message.tempId ?? message.id}
                  data-message-id={message.id}
                  className={`message-item ${showSender ? 'starts-group' : ''} ${
                    message.pending ? 'is-pending' : ''
                  } ${message.deletedAt ? 'is-deleted' : ''}`}
                >
                  {showDay ? (
                    <div className="day-divider" role="separator">
                      <span>{isToday(date) ? 'Today' : formatDay(date)}</span>
                    </div>
                  ) : null}
                  <div className="message-row">
                    {showSender ? (
                      <span
                        className={`avatar sender-avatar room-tone-${senderTone(message.sender.id)}`}
                        aria-hidden="true"
                      >
                        {message.sender.avatarInitials}
                      </span>
                    ) : (
                      <span className="avatar-spacer" aria-hidden="true" />
                    )}
                    <div className="message-content">
                      {showSender ? (
                        <div className="message-heading">
                          <span className="sender-name">{message.sender.displayName}</span>
                          <time
                            className="message-time"
                            dateTime={message.createdAt}
                            title={formatDateTime(message.createdAt)}
                          >
                            {formatClock(message.createdAt)}
                          </time>
                          {message.editedAt ? <span className="edited-marker">edited</span> : null}
                        </div>
                      ) : null}
                      {message.deletedAt ? (
                        <p className="message-deleted">Message removed</p>
                      ) : editingId === message.id ? (
                        <form
                          className="edit-form"
                          onSubmit={async (event) => {
                            event.preventDefault();
                            const text = editBody.trim();
                            if (!text) return;
                            await onEdit(message.id, text);
                            setEditingId(null);
                          }}
                        >
                          <label className="sr-only" htmlFor={`edit-${message.id}`}>
                            Edit message
                          </label>
                          <textarea
                            id={`edit-${message.id}`}
                            value={editBody}
                            onChange={(event) => setEditBody(event.target.value)}
                            rows={Math.min(5, Math.ceil(editBody.length / 70) + 1)}
                            autoFocus
                            maxLength={4000}
                            onKeyDown={(event) => {
                              if (event.key === 'Escape') setEditingId(null);
                              if (event.key === 'Enter' && !event.shiftKey) {
                                event.preventDefault();
                                event.currentTarget.form?.requestSubmit();
                              }
                            }}
                          />
                          <div className="edit-actions">
                            <button type="button" className="text-button" onClick={() => setEditingId(null)}>
                              Cancel
                            </button>
                            <button type="submit" className="button button-primary button-small">
                              Save
                            </button>
                          </div>
                        </form>
                      ) : (
                        <MessageBody body={message.body} />
                      )}

                      {message.pending ? (
                        <div className="pending-row" aria-live="polite">
                          {message.status === 'failed' ? (
                            <>
                              <span className="failed-label">
                                <IconAlert size={14} /> Not sent
                              </span>
                              <button
                                type="button"
                                className="text-button"
                                onClick={() => onRetry(message.clientMessageId)}
                              >
                                Retry
                              </button>
                              <button
                                type="button"
                                className="text-button"
                                onClick={() => onDiscard(message.clientMessageId)}
                              >
                                Discard
                              </button>
                            </>
                          ) : (
                            <span className="sending-label">
                              <span className="sending-dot" aria-hidden="true" /> Sending
                            </span>
                          )}
                        </div>
                      ) : null}

                      {!message.pending && (canEdit || canDelete) ? (
                        <div className="message-actions">
                          {canEdit ? (
                            <button
                              type="button"
                              className="message-action"
                              onClick={() => {
                                setEditingId(message.id);
                                setEditBody(message.body);
                              }}
                              aria-label={`Edit message from ${message.sender.displayName}`}
                            >
                              <IconEdit size={14} />
                            </button>
                          ) : null}
                          {canDelete ? (
                            confirmingId === message.id ? (
                              <span className="delete-confirm">
                                <span>Delete?</span>
                                <button
                                  type="button"
                                  className="message-action danger"
                                  onClick={async () => {
                                    await onDelete(message.id);
                                    setConfirmingId(null);
                                  }}
                                  aria-label="Confirm delete"
                                >
                                  <IconCheck size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="message-action"
                                  onClick={() => setConfirmingId(null)}
                                  aria-label="Cancel delete"
                                >
                                  ×
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="message-action"
                                onClick={() => setConfirmingId(message.id)}
                                aria-label={`Delete message from ${message.sender.displayName}`}
                              >
                                <IconTrash size={14} />
                              </button>
                            )
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <div ref={bottomRef} aria-hidden="true" className="scroll-anchor" />
      </div>

      {!atBottom ? (
        <button type="button" className="jump-latest" onClick={() => scrollToBottom('smooth')}>
          <IconArrowDown size={16} />
          Jump to latest
        </button>
      ) : null}
      {typingLabel ? (
        <div className="typing-bar" aria-live="polite">
          <span className="typing-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {typingLabel}
        </div>
      ) : null}
    </div>
  );
}
