-- Epic B1: Structured session log payload + timestamptz companion column (additive).

ALTER TABLE session_logs
  ADD COLUMN IF NOT EXISTS payload JSONB,
  ADD COLUMN IF NOT EXISTS payload_schema_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_at_tz TIMESTAMPTZ;

-- Backfill timestamptz from legacy timestamp-without-time-zone (interpret as UTC).
UPDATE session_logs
SET created_at_tz = (created_at AT TIME ZONE 'UTC')
WHERE created_at_tz IS NULL AND created_at IS NOT NULL;

UPDATE session_logs
SET created_at_tz = NOW()
WHERE created_at_tz IS NULL;

ALTER TABLE session_logs
  ALTER COLUMN created_at_tz SET DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_session_logs_child_created_tz
  ON session_logs (child_id, created_at_tz DESC);

CREATE INDEX IF NOT EXISTS idx_session_logs_payload_schema
  ON session_logs (payload_schema_version)
  WHERE payload IS NOT NULL;
