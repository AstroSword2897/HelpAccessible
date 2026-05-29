CREATE TABLE IF NOT EXISTS intervention_completions (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  intervention_id TEXT NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'inferred')),
  care_plan_item_id INTEGER REFERENCES care_plan_items(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ic_child_intervention_completed_at
  ON intervention_completions (child_id, intervention_id, completed_at);

CREATE INDEX IF NOT EXISTS idx_ic_child_id ON intervention_completions (child_id);
CREATE INDEX IF NOT EXISTS idx_ic_completed_at ON intervention_completions (completed_at DESC);
