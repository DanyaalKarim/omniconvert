-- OC-SRS-001 v1.1 §7.2 history — the task record (existing, extended) — CR-03, CR-07, CR-08.
-- * A task is owned by exactly one of: a user, or a guest session.
-- * `tool_name` becomes `tool`, restricted to the 32 catalogue slugs (domain tool_slug,
--   so adding a tool later is a single ALTER DOMAIN).
-- * Status follows the async task model: queued → processing → success | failed |
--   cancelled | expired.
-- * `options` must never hold a password (Protect/Unlock passwords travel only in the job).

-- Up Migration

CREATE DOMAIN tool_slug AS TEXT CHECK (VALUE IN (
  'merge-pdf', 'image-to-pdf', 'split-pdf', 'compress-pdf', 'pdf-to-jpg', 'rotate-pdf',
  'protect-pdf', 'unlock-pdf', 'organize-pdf', 'page-numbers', 'watermark-pdf', 'word-to-pdf',
  'powerpoint-to-pdf', 'excel-to-pdf', 'html-to-pdf', 'repair-pdf', 'crop-pdf', 'pdf-to-word',
  'pdf-to-powerpoint', 'pdf-to-excel', 'ocr-pdf', 'pdf-to-pdfa', 'edit-pdf', 'compare-pdf',
  'redact-pdf', 'pdf-forms', 'scan-to-pdf', 'pdf-to-markdown', 'workflows', 'sign-pdf',
  'ai-summarizer', 'translate-pdf'
));

ALTER TABLE history RENAME COLUMN tool_name TO tool;

ALTER TABLE history
  ALTER COLUMN user_id DROP NOT NULL,
  ALTER COLUMN tool TYPE tool_slug,
  ALTER COLUMN status TYPE TEXT,
  ALTER COLUMN status SET DEFAULT 'queued',
  ADD COLUMN guest_session_id UUID REFERENCES guest_sessions (id) ON DELETE CASCADE,
  ADD COLUMN options          JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN input_files      JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN output_filename  TEXT,
  ADD COLUMN output_size_kb   INTEGER,
  ADD COLUMN output_count     INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN error_code       TEXT,
  ADD COLUMN error_message    TEXT,
  ADD COLUMN progress         SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN source_task_id   UUID REFERENCES history (id) ON DELETE SET NULL,
  ADD COLUMN started_at       TIMESTAMPTZ,
  ADD COLUMN finished_at      TIMESTAMPTZ,
  ADD COLUMN expires_at       TIMESTAMPTZ,
  ADD CONSTRAINT history_owner_check CHECK (num_nonnulls(user_id, guest_session_id) = 1),
  ADD CONSTRAINT history_status_check
    CHECK (status IN ('queued', 'processing', 'success', 'failed', 'cancelled', 'expired')),
  ADD CONSTRAINT history_progress_check CHECK (progress BETWEEN 0 AND 100),
  ADD CONSTRAINT history_output_size_check CHECK (output_size_kb IS NULL OR output_size_kb >= 0),
  ADD CONSTRAINT history_output_count_check CHECK (output_count >= 0),
  ADD CONSTRAINT history_options_object_check CHECK (jsonb_typeof(options) = 'object'),
  ADD CONSTRAINT history_options_no_password_check CHECK (NOT (options ? 'password')),
  ADD CONSTRAINT history_input_files_array_check CHECK (jsonb_typeof(input_files) = 'array'),
  ADD CONSTRAINT history_timing_check
    CHECK (finished_at IS NULL OR started_at IS NULL OR finished_at >= started_at);

CREATE INDEX idx_history_guest_created ON history (guest_session_id, created_at DESC)
  WHERE guest_session_id IS NOT NULL;
CREATE INDEX idx_history_active ON history (status, created_at)
  WHERE status IN ('queued', 'processing');
CREATE INDEX idx_history_expires_at ON history (expires_at)
  WHERE expires_at IS NOT NULL AND status <> 'expired';
CREATE INDEX idx_history_source_task ON history (source_task_id)
  WHERE source_task_id IS NOT NULL;

-- Down Migration
-- Guest-owned rows cannot exist under the original schema (user_id NOT NULL), so they are
-- removed before the column becomes required again.

DROP INDEX IF EXISTS idx_history_source_task;
DROP INDEX IF EXISTS idx_history_expires_at;
DROP INDEX IF EXISTS idx_history_active;
DROP INDEX IF EXISTS idx_history_guest_created;

DELETE FROM history WHERE user_id IS NULL;

ALTER TABLE history
  DROP CONSTRAINT IF EXISTS history_timing_check,
  DROP CONSTRAINT IF EXISTS history_input_files_array_check,
  DROP CONSTRAINT IF EXISTS history_options_no_password_check,
  DROP CONSTRAINT IF EXISTS history_options_object_check,
  DROP CONSTRAINT IF EXISTS history_output_count_check,
  DROP CONSTRAINT IF EXISTS history_output_size_check,
  DROP CONSTRAINT IF EXISTS history_progress_check,
  DROP CONSTRAINT IF EXISTS history_status_check,
  DROP CONSTRAINT IF EXISTS history_owner_check,
  DROP COLUMN IF EXISTS expires_at,
  DROP COLUMN IF EXISTS finished_at,
  DROP COLUMN IF EXISTS started_at,
  DROP COLUMN IF EXISTS source_task_id,
  DROP COLUMN IF EXISTS progress,
  DROP COLUMN IF EXISTS error_message,
  DROP COLUMN IF EXISTS error_code,
  DROP COLUMN IF EXISTS output_count,
  DROP COLUMN IF EXISTS output_size_kb,
  DROP COLUMN IF EXISTS output_filename,
  DROP COLUMN IF EXISTS input_files,
  DROP COLUMN IF EXISTS options,
  DROP COLUMN IF EXISTS guest_session_id,
  ALTER COLUMN status SET DEFAULT 'success',
  ALTER COLUMN status TYPE VARCHAR(20),
  ALTER COLUMN tool TYPE VARCHAR(50),
  ALTER COLUMN user_id SET NOT NULL;

ALTER TABLE history RENAME COLUMN tool TO tool_name;

DROP DOMAIN IF EXISTS tool_slug;
