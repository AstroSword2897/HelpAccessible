CREATE TABLE IF NOT EXISTS outcome_snapshots (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  window_days INTEGER NOT NULL DEFAULT 28,
  pattern_ids TEXT[] NOT NULL DEFAULT '{}',
  severity_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  abc_event_count INTEGER NOT NULL DEFAULT 0,
  recommendation_ids TEXT[] NOT NULL DEFAULT '{}',
  adherence_7d NUMERIC(4, 3),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_os_child_snapshot ON outcome_snapshots (child_id, snapshot_at DESC);
