-- Epic A1: Narrow adaptive event log + per-child current state (additive).
-- Legacy adaptive_state_snapshots / adaptive_audit_events remain SoR until cutover.

CREATE TABLE IF NOT EXISTS adaptive_events (
  id BIGSERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL,
  sequence_number INTEGER NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  origin TEXT NOT NULL,
  payload JSONB NOT NULL,
  server_timestamp_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT adaptive_events_schema_version_check CHECK (schema_version >= 1),
  CONSTRAINT adaptive_events_sequence_number_check CHECK (sequence_number >= 0),
  CONSTRAINT adaptive_events_event_id_check CHECK (char_length(event_id) >= 8 AND char_length(event_id) <= 128)
);

CREATE UNIQUE INDEX IF NOT EXISTS adaptive_events_child_sequence_unique
  ON adaptive_events (child_id, sequence_number);
CREATE UNIQUE INDEX IF NOT EXISTS adaptive_events_event_id_unique
  ON adaptive_events (event_id);
CREATE INDEX IF NOT EXISTS idx_adaptive_events_child_id
  ON adaptive_events (child_id);
CREATE INDEX IF NOT EXISTS idx_adaptive_events_created_at
  ON adaptive_events (created_at);
CREATE INDEX IF NOT EXISTS idx_adaptive_events_child_created
  ON adaptive_events (child_id, created_at DESC);

CREATE TABLE IF NOT EXISTS adaptive_state_current (
  child_id INTEGER PRIMARY KEY,
  sequence_number INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  last_event_id TEXT NOT NULL,
  last_event_type TEXT NOT NULL,
  state JSONB NOT NULL,
  landscape_id TEXT,
  ui_contract JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT adaptive_state_current_schema_version_check CHECK (schema_version >= 1),
  CONSTRAINT adaptive_state_current_sequence_number_check CHECK (sequence_number >= 0),
  CONSTRAINT adaptive_state_current_event_id_check CHECK (char_length(last_event_id) >= 8 AND char_length(last_event_id) <= 128)
);

CREATE INDEX IF NOT EXISTS idx_adaptive_state_current_updated_at
  ON adaptive_state_current (updated_at);

-- Optional sparse checkpoints for replay bootstrap (A5 path).
CREATE TABLE IF NOT EXISTS adaptive_state_checkpoints (
  id BIGSERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  sequence_number INTEGER NOT NULL,
  snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT adaptive_state_checkpoints_schema_version_check CHECK (schema_version >= 1),
  CONSTRAINT adaptive_state_checkpoints_sequence_number_check CHECK (sequence_number >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS adaptive_state_checkpoints_child_sequence_unique
  ON adaptive_state_checkpoints (child_id, sequence_number);
CREATE INDEX IF NOT EXISTS idx_adaptive_state_checkpoints_child_id
  ON adaptive_state_checkpoints (child_id);
