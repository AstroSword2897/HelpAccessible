CREATE TABLE IF NOT EXISTS adaptive_state_snapshots (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  sequence_number INTEGER NOT NULL,
  snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT adaptive_state_snapshots_schema_version_check CHECK (schema_version >= 1),
  CONSTRAINT adaptive_state_snapshots_sequence_number_check CHECK (sequence_number >= 0)
);

CREATE INDEX IF NOT EXISTS idx_adaptive_state_snapshots_child_id
  ON adaptive_state_snapshots (child_id);
CREATE INDEX IF NOT EXISTS idx_adaptive_state_snapshots_created_at
  ON adaptive_state_snapshots (created_at);
CREATE UNIQUE INDEX IF NOT EXISTS adaptive_state_snapshots_child_sequence_unique
  ON adaptive_state_snapshots (child_id, sequence_number);

CREATE TABLE IF NOT EXISTS adaptive_audit_events (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  sequence_number INTEGER NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  audit JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT adaptive_audit_events_schema_version_check CHECK (schema_version >= 1),
  CONSTRAINT adaptive_audit_events_sequence_number_check CHECK (sequence_number >= 0),
  CONSTRAINT adaptive_audit_events_event_id_check CHECK (char_length(event_id) >= 8 AND char_length(event_id) <= 128)
);

CREATE INDEX IF NOT EXISTS idx_adaptive_audit_events_child_id
  ON adaptive_audit_events (child_id);
CREATE INDEX IF NOT EXISTS idx_adaptive_audit_events_created_at
  ON adaptive_audit_events (created_at);
CREATE INDEX IF NOT EXISTS idx_adaptive_audit_events_sequence_number
  ON adaptive_audit_events (sequence_number);
CREATE INDEX IF NOT EXISTS idx_adaptive_audit_events_event_id
  ON adaptive_audit_events (event_id);
