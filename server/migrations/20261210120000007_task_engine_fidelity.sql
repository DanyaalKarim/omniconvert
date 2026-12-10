-- OC-SRS-001 v1.1 FR-T12-03/04 (CR-11, CR-12) — task engine and fidelity results.
-- `engine` names what produced the output (e.g. 'pdf-lib', 'sharp', 'gotenberg-libreoffice').
-- `fidelity` holds the Word → PDF fidelity gate result: expected vs. actual page count, fonts
-- requested vs. embedded, substitutions. NULL for tools without a gate.

-- Up Migration

ALTER TABLE history
  ADD COLUMN engine   TEXT,
  ADD COLUMN fidelity JSONB,
  ADD CONSTRAINT history_fidelity_object_check
    CHECK (fidelity IS NULL OR jsonb_typeof(fidelity) = 'object');

-- Down Migration

ALTER TABLE history
  DROP CONSTRAINT IF EXISTS history_fidelity_object_check,
  DROP COLUMN IF EXISTS fidelity,
  DROP COLUMN IF EXISTS engine;
