-- OC-SRS-001 v1.1 §7 — Baseline: the two tables that existed before Phase 1, recorded exactly.
-- On the existing Neon database this is a no-op (IF NOT EXISTS); on a fresh database
-- (CI, a new machine) it creates the same starting point.
-- gen_random_uuid() is built into PostgreSQL 13+, so no extension is required.

-- Up Migration

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          VARCHAR(100) NOT NULL,
  email         VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS history (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  tool_name  VARCHAR(50) NOT NULL,
  status     VARCHAR(20) NOT NULL DEFAULT 'success',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_history_user_created ON history (user_id, created_at DESC);

-- Down Migration

DROP TABLE IF EXISTS history;
DROP TABLE IF EXISTS users;
