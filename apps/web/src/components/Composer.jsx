import { useEffect, useRef, useState } from 'react';
import { MAX_MESSAGE_LENGTH } from '@murmur/shared';
import { IconSend } from './Icons.jsx';

/**
 * @param {{
 *   room: any,
 *   onSend: (body: string) => void,
 *   onTyping: (typing: boolean) => void,
 *   connection: string,
 * }} props
 */
export function Composer({ room, onSend, onTyping, connection }) {
  const [body, setBody] = useState('');
  const textareaRef = useRef(/** @type {HTMLTextAreaElement | null} */ (null));
  const typingSentRef = useRef(false);
  const lastTypingRef = useRef(0);
  const stopTimerRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));

  useEffect(() => {
    setBody('');
    typingSentRef.current = false;
    return () => {
      if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
      if (typingSentRef.current) onTyping(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id]);

  function resize() {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 180)}px`;
  }

  function stopTyping() {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    if (typingSentRef.current) {
      typingSentRef.current = false;
      onTyping(false);
    }
  }

  function scheduleStop() {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    stopTimerRef.current = setTimeout(stopTyping, 3_000);
  }

  /** @param {string} value */
  function handleChange(value) {
    setBody(value);
    const now = Date.now();
    if (value.trim() && now - lastTypingRef.current > 2_500) {
      lastTypingRef.current = now;
      typingSentRef.current = true;
      onTyping(true);
    }
    if (!value.trim()) stopTyping();
    else scheduleStop();
    resize();
  }

  function submit() {
    const text = body.trim();
    if (!text) return;
    onSend(text);
    setBody('');
    stopTyping();
    requestAnimationFrame(() => {
      const node = textareaRef.current;
      if (node) {
        node.style.height = 'auto';
        node.focus();
      }
    });
  }

  const remaining = MAX_MESSAGE_LENGTH - body.length;
  const offline = connection !== 'open';

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label className="sr-only" htmlFor="composer-input">
        Message {room.name}
      </label>
      <textarea
        id="composer-input"
        ref={textareaRef}
        className="composer-input"
        value={body}
        onChange={(event) => handleChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submit();
          }
          if (event.key === 'Escape') {
            event.currentTarget.blur();
          }
        }}
        onBlur={stopTyping}
        placeholder={offline ? `Write to ${room.name} — will send when reconnected` : `Message ${room.name}`}
        rows={1}
        maxLength={MAX_MESSAGE_LENGTH}
        aria-describedby="composer-help"
      />
      <div className="composer-side">
        {remaining < 400 ? (
          <span className={`char-count ${remaining < 80 ? 'is-low' : ''}`} aria-live="polite">
            {remaining}
          </span>
        ) : null}
        <button
          type="submit"
          className="send-button"
          disabled={!body.trim()}
          aria-label="Send message"
        >
          <IconSend size={19} />
        </button>
      </div>
      <p id="composer-help" className="sr-only">
        Press Enter to send, Shift and Enter for a new line.
        {offline ? ' You are offline; messages will be queued.' : ''}
      </p>
    </form>
  );
}
