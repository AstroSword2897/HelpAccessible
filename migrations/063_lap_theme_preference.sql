-- Learn & Play theme preference (caregiver override only).
-- Kid preference is migration 064 after legal sign-off — do not add kid_preference here.

CREATE TABLE IF NOT EXISTS lap_theme_preference (
  child_id INTEGER PRIMARY KEY REFERENCES child_profiles(id) ON DELETE CASCADE,
  override TEXT NOT NULL DEFAULT 'auto'
    CHECK (override IN ('auto', 'train_station', 'dino_dig')),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by_user_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS lap_theme_pref_audit (
  id BIGSERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  actor_user_id INTEGER REFERENCES users(id),
  actor_role TEXT NOT NULL CHECK (actor_role IN ('caregiver')),
  previous_override TEXT,
  new_override TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lap_theme_pref_audit_child
  ON lap_theme_pref_audit (child_id, occurred_at DESC);
