import { useEffect, useRef, useState } from 'react';
import { IconSearch, IconClose } from './Icons.jsx';
import { formatDateTime } from '../lib/time.js';

/** @param {string} text */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @param {{ text: string, query: string }} props
 */
function Highlight({ text, query }) {
  if (!query.trim()) return <>{text}</>;
  const pattern = new RegExp(`(${escapeRegExp(query.trim())})`, 'gi');
  const parts = text.split(pattern);
  return (
    <>
      {parts.map((part, index) =>
        part.toLowerCase() === query.trim().toLowerCase() ? <mark key={index}>{part}</mark> : part,
      )}
    </>
  );
}

/**
 * @param {{
 *   query: string,
 *   onQueryChange: (value: string) => void,
 *   onSubmit: () => void,
 *   results: any[] | null,
 *   loading: boolean,
 *   onClose: () => void,
 *   onSelect: (messageId: string) => void,
 *   roomName: string,
 * }} props
 */
export function SearchPanel({
  query,
  onQueryChange,
  onSubmit,
  results,
  loading,
  onClose,
  onSelect,
  roomName,
}) {
  const inputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const [error, setError] = useState('');

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <section className="search-panel" aria-label={`Search ${roomName}`}>
      <form
        className="search-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (query.trim().length < 2) {
            setError('Type at least two characters.');
            return;
          }
          setError('');
          onSubmit();
        }}
      >
        <IconSearch size={17} />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => {
            onQueryChange(event.target.value);
            setError('');
          }}
          placeholder={`Search messages in ${roomName}`}
          aria-label="Search messages"
          maxLength={100}
        />
        <button type="submit" className="button button-primary button-small" disabled={loading}>
          {loading ? 'Searching…' : 'Search'}
        </button>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close search">
          <IconClose size={16} />
        </button>
      </form>
      {error ? (
        <p className="form-alert" role="alert">
          {error}
        </p>
      ) : null}
      {results ? (
        <div className="search-results" aria-live="polite">
          <p className="search-count">
            {results.length === 0
              ? 'No messages matched. Try a different word.'
              : `${results.length} result${results.length === 1 ? '' : 's'} in ${roomName}`}
          </p>
          {results.length > 0 ? (
            <ul>
              {results.map((message) => (
                <li key={message.id}>
                  <button type="button" className="search-result" onClick={() => onSelect(message.id)}>
                    <span className="search-result-head">
                      <strong>{message.sender.displayName}</strong>
                      <time dateTime={message.createdAt}>{formatDateTime(message.createdAt)}</time>
                    </span>
                    <span className="search-result-body">
                      <Highlight text={message.body} query={query} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
