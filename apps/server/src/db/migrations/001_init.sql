-- 001 — core identity, rooms, messages and invites.
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  display_name text NOT NULL,
  avatar_initials text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_email_lower_uidx ON users (lower(email));

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  csrf_token text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  visibility text NOT NULL CHECK (visibility IN ('public', 'private')),
  color_key text NOT NULL CHECK (
    color_key IN ('indigo', 'teal', 'amber', 'rose', 'violet', 'lime', 'sky', 'clay')
  ),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  last_seq bigint NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX rooms_public_idx ON rooms (visibility, created_at DESC);
CREATE INDEX rooms_owner_idx ON rooms (owner_id);

CREATE TABLE memberships (
  room_id uuid NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'moderator', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_read_seq bigint NOT NULL DEFAULT 0 CHECK (last_read_seq >= 0),
  PRIMARY KEY (room_id, user_id)
);

CREATE INDEX memberships_user_idx ON memberships (user_id, joined_at DESC);
CREATE INDEX memberships_room_role_idx ON memberships (room_id, role);

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  seq bigint NOT NULL CHECK (seq > 0),
  sender_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  client_message_id uuid NOT NULL,
  body text NOT NULL,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', body)) STORED,
  revision bigint NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  CONSTRAINT messages_room_seq_unique UNIQUE (room_id, seq),
  CONSTRAINT messages_sender_client_unique UNIQUE (sender_id, client_message_id)
);

CREATE INDEX messages_room_seq_idx ON messages (room_id, seq DESC);
CREATE INDEX messages_room_revision_idx ON messages (room_id, revision);
CREATE INDEX messages_search_idx ON messages USING gin (search_vector);
CREATE INDEX messages_room_unread_idx ON messages (room_id, seq) WHERE deleted_at IS NULL;

CREATE TABLE invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);

CREATE INDEX invites_room_idx ON invites (room_id, created_at DESC);
CREATE INDEX invites_expiry_idx ON invites (expires_at);
