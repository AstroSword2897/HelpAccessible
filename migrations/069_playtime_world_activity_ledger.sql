-- Persistent, non-clinical Playtime "world state" (AU-PLAY-03).
--
-- playtime_world_activity_ledger: one row per ACCEPTED trial, unique on (child_id, trial_id) so
-- neither a server restart (the in-memory trialById dedup map in
-- registerLearnAndPlayRoutes.ts is NOT durable) nor a client offline-queue replay can ever
-- double-count. Unlocks are always derived by counting this table, never stored as a mutable
-- scalar.
CREATE TABLE IF NOT EXISTS playtime_world_activity_ledger (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  trial_id TEXT NOT NULL,
  location_id TEXT NOT NULL CHECK (location_id IN ('train_station','dino_dig')),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS playtime_world_activity_ledger_child_trial_unique
  ON playtime_world_activity_ledger(child_id, trial_id);
CREATE INDEX IF NOT EXISTS idx_playtime_world_activity_ledger_child
  ON playtime_world_activity_ledger(child_id, occurred_at);

-- playtime_world_visit: singleton per child — just "which location did the child last tap
-- into," so My World can restore the child's place across sessions. Not versioned/audited like
-- lap_theme_preference: this is child-driven navigation state, not a caregiver setting.
CREATE TABLE IF NOT EXISTS playtime_world_visit (
  child_id INTEGER PRIMARY KEY REFERENCES child_profiles(id) ON DELETE CASCADE,
  last_visited_location_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
