import { useState } from 'react';
import { ROOM_COLORS, createRoomSchema, updateRoomSchema } from '@murmur/shared';
import { Modal } from './Modal.jsx';
import { IconGlobe, IconLock } from './Icons.jsx';

/**
 * @param {{
 *   room?: any | null,
 *   onSubmit: (input: any) => Promise<any>,
 *   onClose: () => void,
 * }} props
 */
export function RoomModal({ room = null, onSubmit, onClose }) {
  const editing = Boolean(room);
  const [values, setValues] = useState({
    name: room?.name ?? '',
    description: room?.description ?? '',
    visibility: room?.visibility ?? 'public',
    colorKey: room?.colorKey ?? 'indigo',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  /** @param {React.FormEvent<HTMLFormElement>} event */
  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    const schema = editing ? updateRoomSchema : createRoomSchema;
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form.');
      return;
    }
    setSaving(true);
    try {
      await onSubmit(parsed.data);
      onClose();
    } catch (submitError) {
      setError(/** @type {Error} */ (submitError).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={editing ? 'Room settings' : 'Create a room'}
      description={
        editing
          ? 'Rename the room or change its colour identity. Colour is never the only cue.'
          : 'Pick a colour identity now; the owner can change it later.'
      }
      onClose={onClose}
    >
      <form className="modal-form" onSubmit={handleSubmit}>
        <div className={`room-preview room-tone-${values.colorKey}`}>
          <span className="room-monogram room-monogram-large" aria-hidden="true">
            {(values.name || '?').slice(0, 1).toUpperCase()}
          </span>
          <span>
            <strong>{values.name || 'Untitled room'}</strong>
            <small>
              {values.visibility === 'private' ? <IconLock size={12} /> : <IconGlobe size={12} />}
              {values.visibility === 'private' ? 'Private · invite only' : 'Public · anyone can join'}
            </small>
          </span>
        </div>

        <label className="field">
          <span>Room name</span>
          <input
            value={values.name}
            onChange={(event) => setValues((current) => ({ ...current, name: event.target.value }))}
            maxLength={64}
            placeholder="Design Critique"
            required
          />
        </label>

        <label className="field">
          <span>Description <small>(optional)</small></span>
          <textarea
            value={values.description}
            onChange={(event) =>
              setValues((current) => ({ ...current, description: event.target.value }))
            }
            maxLength={280}
            rows={2}
            placeholder="What belongs in this room?"
          />
        </label>

        {!editing ? (
          <fieldset className="field">
            <legend>Visibility</legend>
            <div className="segmented" role="radiogroup" aria-label="Room visibility">
              <label className={values.visibility === 'public' ? 'is-selected' : ''}>
                <input
                  type="radio"
                  name="visibility"
                  value="public"
                  checked={values.visibility === 'public'}
                  onChange={() => setValues((current) => ({ ...current, visibility: 'public' }))}
                />
                <IconGlobe size={16} />
                <span>
                  Public
                  <small>Listed for anyone to join</small>
                </span>
              </label>
              <label className={values.visibility === 'private' ? 'is-selected' : ''}>
                <input
                  type="radio"
                  name="visibility"
                  value="private"
                  checked={values.visibility === 'private'}
                  onChange={() => setValues((current) => ({ ...current, visibility: 'private' }))}
                />
                <IconLock size={16} />
                <span>
                  Private
                  <small>Invite link only</small>
                </span>
              </label>
            </div>
          </fieldset>
        ) : null}

        <fieldset className="field">
          <legend>Colour identity</legend>
          <div className="color-picker">
            {ROOM_COLORS.map((color) => (
              <label
                key={color.key}
                className={`color-option room-tone-${color.key} ${
                  values.colorKey === color.key ? 'is-selected' : ''
                }`}
              >
                <input
                  type="radio"
                  name="colorKey"
                  value={color.key}
                  checked={values.colorKey === color.key}
                  onChange={() => setValues((current) => ({ ...current, colorKey: color.key }))}
                />
                <span className="color-swatch" aria-hidden="true" />
                <span>{color.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {error ? (
          <p className="form-alert" role="alert">
            {error}
          </p>
        ) : null}

        <div className="modal-actions">
          <button type="button" className="button button-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button button-primary" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Create room'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
