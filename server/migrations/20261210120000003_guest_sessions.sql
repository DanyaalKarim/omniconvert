-- OC-SRS-001 v1.1 §7.2 guest_sessions (new) — CR-01 guest access.
-- The id is signed into the guest cookie (GUEST_SESSION_SECRET); only a salted hash of the
-- client IP is stored. Sessions live 24 hours; claimed_by_user_id is set when the guest
-- registers or signs in (FR-GST-07).

-- Up Migration

CREATE TABLE guest_sessions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_hash            TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at         TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '24 hours',
  claimed_by_user_id UUID REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT guest_sessions_expiry_check CHECK (expires_at > created_at)
);

CREATE INDEX idx_guest_sessions_expires_at ON guest_sessions (expires_at);
CREATE INDEX idx_guest_sessions_ip_hash_created ON guest_sessions (ip_hash, created_at DESC);

-- Down Migration

DROP TABLE IF EXISTS guest_sessions;
