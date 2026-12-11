-- OC-SRS-001 v1.1 §7.2 — Phase 13/14 tables and columns.
-- * users: Google sign-in (FR-AUTH-12) — an account may have no password (Google only);
--   `sessions_valid_after` signs out every other session after a password change (ASVS V3.3).
-- * share_links (FR-SHR-01…04): only the SHA-256 of the 128-bit token is stored; a link never
--   outlives the task's files and is revoked by "Delete now".
-- * subscriptions (FR-PLN-04/05): only provider IDs, plan, status and period end. No card data.
-- * billing_events: provider webhook event IDs already applied (replays are ignored).

-- Up Migration

ALTER TABLE users
  ALTER COLUMN password_hash DROP NOT NULL,
  ADD COLUMN google_sub           TEXT UNIQUE,
  ADD COLUMN sessions_valid_after TIMESTAMPTZ,
  ADD CONSTRAINT users_sign_in_method_check
    CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL);

CREATE TABLE share_links (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash     TEXT NOT NULL UNIQUE,
  task_id        UUID NOT NULL REFERENCES history(id) ON DELETE CASCADE,
  created_by     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at     TIMESTAMPTZ NOT NULL,
  revoked_at     TIMESTAMPTZ,
  download_count INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT share_links_token_hash_check CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT share_links_expiry_check CHECK (expires_at > created_at),
  CONSTRAINT share_links_download_count_check CHECK (download_count >= 0)
);
CREATE INDEX share_links_task_idx ON share_links (task_id);

CREATE TABLE subscriptions (
  user_id                  UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  provider                 TEXT NOT NULL,
  provider_customer_id     TEXT NOT NULL,
  provider_subscription_id TEXT NOT NULL UNIQUE,
  plan                     TEXT NOT NULL DEFAULT 'premium',
  billing_interval         TEXT,
  status                   TEXT NOT NULL,
  current_period_end       TIMESTAMPTZ,
  cancel_at_period_end     BOOLEAN NOT NULL DEFAULT false,
  last_event_at            TIMESTAMPTZ NOT NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT subscriptions_provider_check CHECK (provider IN ('paddle', 'mock')),
  CONSTRAINT subscriptions_plan_check CHECK (plan IN ('premium')),
  CONSTRAINT subscriptions_interval_check CHECK (billing_interval IN ('month', 'year')),
  CONSTRAINT subscriptions_status_check
    CHECK (status IN ('active', 'trialing', 'past_due', 'paused', 'canceled'))
);
CREATE INDEX subscriptions_lapse_idx ON subscriptions (current_period_end) WHERE status = 'canceled';

CREATE TRIGGER subscriptions_set_updated_at
  BEFORE UPDATE ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE billing_events (
  event_id    TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  event_type  TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Down Migration

DROP TABLE IF EXISTS billing_events;
DROP TABLE IF EXISTS subscriptions;
DROP TABLE IF EXISTS share_links;

DELETE FROM users WHERE password_hash IS NULL;
ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_sign_in_method_check,
  DROP COLUMN IF EXISTS sessions_valid_after,
  DROP COLUMN IF EXISTS google_sub,
  ALTER COLUMN password_hash SET NOT NULL;
