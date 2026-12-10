-- OC-SRS-001 v1.1 §7.2 users (existing, extended) — CR-07.
-- * Emails are stored lower-case, so the existing UNIQUE constraint is case-insensitive.
-- * `name` is the display name and becomes optional (≤ 80 characters for new values is
--   enforced by the API validator; the column keeps its original width).
-- * plan, theme_preference and updated_at are MVP; Google sign-in and email verification
--   columns arrive with their v1 features.

-- Up Migration

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

ALTER TABLE users
  ALTER COLUMN name DROP NOT NULL,
  ADD COLUMN plan             TEXT NOT NULL DEFAULT 'free',
  ADD COLUMN theme_preference TEXT NOT NULL DEFAULT 'system',
  ADD COLUMN updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD CONSTRAINT users_plan_check CHECK (plan IN ('free', 'premium')),
  ADD CONSTRAINT users_theme_preference_check CHECK (theme_preference IN ('system', 'light', 'dark')),
  ADD CONSTRAINT users_email_lowercase_check CHECK (email = lower(email));

CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Down Migration

DROP TRIGGER IF EXISTS users_set_updated_at ON users;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_email_lowercase_check,
  DROP CONSTRAINT IF EXISTS users_theme_preference_check,
  DROP CONSTRAINT IF EXISTS users_plan_check,
  DROP COLUMN IF EXISTS updated_at,
  DROP COLUMN IF EXISTS theme_preference,
  DROP COLUMN IF EXISTS plan,
  ALTER COLUMN name SET NOT NULL;

DROP FUNCTION IF EXISTS set_updated_at();
