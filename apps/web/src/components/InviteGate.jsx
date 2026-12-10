import { useState } from 'react';
import { IconGlobe, IconLock } from './Icons.jsx';

/**
 * @param {{
 *   invite: any | null,
 *   loading: boolean,
 *   error: string,
 *   onAccept: () => Promise<void>,
 *   onDecline: () => void,
 * }} props
 */
export function InviteGate({ invite, loading, error, onAccept, onDecline }) {
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState('');

  return (
    <main className="invite-gate">
      <div className={`invite-card ${invite ? `room-tone-${invite.colorKey}` : ''}`}>
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            m
          </span>
          <span>murmur</span>
        </div>
        {loading ? <p className="muted">Checking your invite…</p> : null}
        {error && !loading ? (
          <>
            <h1>This invite is not available</h1>
            <p className="muted">{error}</p>
            <button type="button" className="button button-primary" onClick={onDecline}>
              Go to Murmur
            </button>
          </>
        ) : null}
        {invite && !loading ? (
          <>
            <span className="invite-monogram room-monogram room-monogram-large" aria-hidden="true">
              {invite.roomName.slice(0, 1).toUpperCase()}
            </span>
            <p className="eyebrow">You have been invited to</p>
            <h1>{invite.roomName}</h1>
            <p className="invite-visibility">
              {invite.visibility === 'private' ? <IconLock size={15} /> : <IconGlobe size={15} />}
              {invite.visibility === 'private' ? 'Private room' : 'Public room'}
            </p>
            {acceptError ? (
              <p className="form-alert" role="alert">
                {acceptError}
              </p>
            ) : null}
            <div className="invite-actions">
              <button type="button" className="button button-quiet" onClick={onDecline}>
                Not now
              </button>
              <button
                type="button"
                className="button button-primary"
                disabled={accepting}
                onClick={async () => {
                  setAccepting(true);
                  setAcceptError('');
                  try {
                    await onAccept();
                  } catch (submitError) {
                    setAcceptError(/** @type {Error} */ (submitError).message);
                    setAccepting(false);
                  }
                }}
              >
                {accepting ? 'Joining…' : `Join ${invite.roomName}`}
              </button>
            </div>
          </>
        ) : null}
      </div>
    </main>
  );
}
