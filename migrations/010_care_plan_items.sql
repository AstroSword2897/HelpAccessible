CREATE TABLE IF NOT EXISTS care_plan_items (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  goal_text TEXT NOT NULL,
  review_date TIMESTAMPTZ NOT NULL,
  notes TEXT,
  status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_care_plan_items_child_id
  ON care_plan_items(child_id);

CREATE INDEX IF NOT EXISTS idx_care_plan_items_review_date
  ON care_plan_items(review_date);

