CREATE TABLE IF NOT EXISTS crisis_suppression_rules (
  id               SERIAL PRIMARY KEY,
  child_id         INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  trigger_type     TEXT NOT NULL,
  suppressed_until TIMESTAMPTZ NOT NULL,
  created_by_event INTEGER REFERENCES crisis_events(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (child_id, trigger_type)
);

CREATE INDEX IF NOT EXISTS idx_csr_child ON crisis_suppression_rules (child_id);
