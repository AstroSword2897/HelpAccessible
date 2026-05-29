CREATE TABLE IF NOT EXISTS behavior_events (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  antecedent TEXT NOT NULL,
  behavior TEXT NOT NULL,
  consequence TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'medium',
  context_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_behavior_events_child_id
  ON behavior_events(child_id);

CREATE INDEX IF NOT EXISTS idx_behavior_events_occurred_at
  ON behavior_events(occurred_at);

CREATE INDEX IF NOT EXISTS idx_behavior_events_severity
  ON behavior_events(severity);

