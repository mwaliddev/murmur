import { useState } from 'react';
import { updateProfileSchema } from '@murmur/shared';
import { Modal } from './Modal.jsx';
import { IconLogout } from './Icons.jsx';

/**
 * @param {{
 *   user: any,
 *   onSave: (displayName: string) => Promise<void>,
 *   onLogout: () => void,
 *   onClose: () => void,
 * }} props
 */
export function ProfileModal({ user, onSave, onLogout, onClose }) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  /** @param {React.FormEvent<HTMLFormElement>} event */
  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    const parsed = updateProfileSchema.safeParse({ displayName });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check your name.');
      return;
    }
    setSaving(true);
    try {
      await onSave(parsed.data.displayName);
      onClose();
    } catch (saveError) {
      setError(/** @type {Error} */ (saveError).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Your profile" description="This is how you appear in rooms." onClose={onClose} size="small">
      <form className="modal-form" onSubmit={handleSubmit}>
        <div className="profile-preview">
          <span className="avatar avatar-large" aria-hidden="true">
            {user.avatarInitials}
          </span>
          <span>
            <strong>{user.displayName}</strong>
            <small>{user.email}</small>
          </span>
        </div>
        <label className="field">
          <span>Display name</span>
          <input
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            maxLength={40}
            required
          />
        </label>
        {error ? (
          <p className="form-alert" role="alert">
            {error}
          </p>
        ) : null}
        <div className="modal-actions split">
          <button type="button" className="button button-quiet danger-text" onClick={onLogout}>
            <IconLogout size={16} /> Sign out
          </button>
          <span className="action-cluster">
            <button type="button" className="button button-quiet" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </span>
        </div>
      </form>
    </Modal>
  );
}
