import { useEffect, useState } from 'react';
import { Modal } from './Modal.jsx';
import { IconCopy, IconLink } from './Icons.jsx';
import { formatDateTime } from '../lib/time.js';

/**
 * @param {{
 *   room: any,
 *   onCreate: (expiresInMinutes: number) => Promise<{ token: string, invite: any }>,
 *   onClose: () => void,
 * }} props
 */
export function InviteModal({ room, onCreate, onClose }) {
  const [expiresInMinutes, setExpiresInMinutes] = useState(1440);
  const [invite, setInvite] = useState(/** @type {any | null} */ (null));
  const [status, setStatus] = useState('loading');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  async function generate(minutes = expiresInMinutes) {
    setStatus('loading');
    setError('');
    try {
      const result = await onCreate(minutes);
      setInvite(result);
      setStatus('ready');
    } catch (createError) {
      setError(/** @type {Error} */ (createError).message);
      setStatus('error');
    }
  }

  useEffect(() => {
    void generate(1440);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const link = invite ? `${window.location.origin}/invite/${invite.token}` : '';

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_500);
    } catch {
      setError('Copy failed. Select the link and copy it manually.');
    }
  }

  return (
    <Modal
      title={`Invite people to ${room.name}`}
      description="Anyone with this link can join until it expires. Invites are hashed at rest."
      onClose={onClose}
      size="small"
    >
      <div className="invite-body">
        {status === 'loading' ? <p className="muted">Creating a fresh invite link…</p> : null}
        {status === 'error' ? (
          <p className="form-alert" role="alert">
            {error}
          </p>
        ) : null}
        {status === 'ready' && invite ? (
          <>
            <label className="field">
              <span>Invite link</span>
              <div className="copy-row">
                <input readOnly value={link} onFocus={(event) => event.target.select()} />
                <button type="button" className="button button-primary button-small" onClick={copy}>
                  <IconCopy size={15} />
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </label>
            <p className="invite-expiry">
              <IconLink size={14} /> Expires {formatDateTime(invite.invite.expiresAt)}
            </p>
            <div className="invite-controls">
              <label className="field inline">
                <span>Replace with</span>
                <select
                  value={expiresInMinutes}
                  onChange={(event) => setExpiresInMinutes(Number(event.target.value))}
                >
                  <option value={60}>1 hour</option>
                  <option value={1440}>24 hours</option>
                  <option value={10080}>7 days</option>
                </select>
              </label>
              <button
                type="button"
                className="button button-quiet button-small"
                onClick={() => generate()}
              >
                New link
              </button>
            </div>
            {error ? (
              <p className="form-alert" role="alert">
                {error}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </Modal>
  );
}
