-- OC-SRS-001 v1.1 §7.2 files (new) — CR-02 two-hour object storage.
-- One row per stored object (upload or result). The object key is random (FR-STO-10);
-- expires_at is upload + 2 hours, and the expiry job (every 5 minutes) sets deleted_at once
-- the object is removed from storage.

-- Up Migration

CREATE TABLE files (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id          UUID REFERENCES users (id) ON DELETE CASCADE,
  owner_guest_session_id UUID REFERENCES guest_sessions (id) ON DELETE CASCADE,
  task_id                UUID REFERENCES history (id) ON DELETE CASCADE,
  role                   TEXT NOT NULL,
  object_key             TEXT NOT NULL UNIQUE,
  original_name          VARCHAR(255) NOT NULL,
  mime_type              VARCHAR(127) NOT NULL,
  size_bytes             BIGINT NOT NULL,
  page_count             INTEGER,
  sha256                 CHAR(64),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at             TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '2 hours',
  deleted_at             TIMESTAMPTZ,
  CONSTRAINT files_owner_check CHECK (num_nonnulls(owner_user_id, owner_guest_session_id) = 1),
  CONSTRAINT files_role_check CHECK (role IN ('input', 'output')),
  CONSTRAINT files_output_task_check CHECK (role = 'input' OR task_id IS NOT NULL),
  CONSTRAINT files_size_check CHECK (size_bytes >= 0),
  CONSTRAINT files_page_count_check CHECK (page_count IS NULL OR page_count >= 0),
  CONSTRAINT files_sha256_check CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT files_expiry_check CHECK (expires_at > created_at)
);

CREATE INDEX idx_files_task ON files (task_id) WHERE task_id IS NOT NULL;
CREATE INDEX idx_files_owner_user ON files (owner_user_id, created_at DESC)
  WHERE owner_user_id IS NOT NULL;
CREATE INDEX idx_files_owner_guest ON files (owner_guest_session_id, created_at DESC)
  WHERE owner_guest_session_id IS NOT NULL;
-- Used by the expiry job: live objects whose time is up.
CREATE INDEX idx_files_expiry ON files (expires_at) WHERE deleted_at IS NULL;

-- Down Migration

DROP TABLE IF EXISTS files;
