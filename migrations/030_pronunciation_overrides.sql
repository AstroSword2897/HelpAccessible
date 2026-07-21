CREATE TABLE IF NOT EXISTS pronunciation_overrides (
  id SERIAL PRIMARY KEY,
  child_id INTEGER REFERENCES child_profiles(id) ON DELETE CASCADE,
  term TEXT NOT NULL,
  spoken TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general'
    CHECK (category IN ('medical', 'aac', 'medication', 'name', 'location', 'general')),
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  source TEXT NOT NULL DEFAULT 'caregiver'
    CHECK (source IN ('seed', 'caregiver', 'g2p_cache')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Global rows: child_id IS NULL. Per-child rows: child_id set.
CREATE UNIQUE INDEX IF NOT EXISTS pronunciation_overrides_global_term_uidx
  ON pronunciation_overrides (lower(term))
  WHERE child_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS pronunciation_overrides_child_term_uidx
  ON pronunciation_overrides (child_id, lower(term))
  WHERE child_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS pronunciation_overrides_child_id_idx
  ON pronunciation_overrides (child_id);

CREATE INDEX IF NOT EXISTS pronunciation_overrides_category_idx
  ON pronunciation_overrides (category);
