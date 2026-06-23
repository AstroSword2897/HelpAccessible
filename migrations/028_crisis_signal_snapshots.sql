CREATE TABLE IF NOT EXISTS crisis_signal_snapshots (
  id                   SERIAL PRIMARY KEY,
  child_id             INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  captured_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source               TEXT NOT NULL
    CHECK (source IN ('abc_ingest', 'tablet_ingest', 'sweep', 'manual_sos')),
  window_days          INTEGER NOT NULL DEFAULT 28,
  pattern_ids          JSONB NOT NULL DEFAULT '[]',
  action_pattern_ids   JSONB NOT NULL DEFAULT '[]',
  recommendation_ids   JSONB NOT NULL DEFAULT '[]',
  abc_event_count      INTEGER NOT NULL DEFAULT 0,
  tablet_summary       JSONB NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_css_child_captured
  ON crisis_signal_snapshots (child_id, captured_at DESC);
