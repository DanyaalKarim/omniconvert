-- OC-SRS-001 v1.1 §7.2 usage_events (new) — CR-09 plan limits.
-- One row per task started, used for the rolling 24-hour task limits
-- (guest 10, free 30) and purged after 7 days.

-- Up Migration

CREATE TABLE usage_events (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id          UUID REFERENCES users (id) ON DELETE CASCADE,
  guest_session_id UUID REFERENCES guest_sessions (id) ON DELETE CASCADE,
  tool             tool_slug NOT NULL,
  bytes_in         BIGINT NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT usage_events_owner_check CHECK (num_nonnulls(user_id, guest_session_id) = 1),
  CONSTRAINT usage_events_bytes_check CHECK (bytes_in >= 0)
);

CREATE INDEX idx_usage_events_user_created ON usage_events (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;
CREATE INDEX idx_usage_events_guest_created ON usage_events (guest_session_id, created_at DESC)
  WHERE guest_session_id IS NOT NULL;
-- Used by the 7-day purge.
CREATE INDEX idx_usage_events_created ON usage_events (created_at);

-- Down Migration

DROP TABLE IF EXISTS usage_events;
