-- AU-PLAY-05: world progression, collections, customization and caregiver reset.
--
-- Three tables, all per-child and all cascade-deleted with the child profile:
--   playtime_world_progress       append-only, idempotent record of earned collectibles
--   playtime_world_customization  the child's cosmetic choices (preset ids only)
--   playtime_world_reset_audit    who reset a world, when, and how much was cleared
--
-- None of these hold clinical or behavioural data, and nothing here is derived from trials.

BEGIN;

CREATE TABLE IF NOT EXISTS playtime_world_progress (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Earning the same item twice is a no-op, not a duplicate row.
CREATE UNIQUE INDEX IF NOT EXISTS playtime_world_progress_child_item_unique
  ON playtime_world_progress(child_id, item_id);

CREATE INDEX IF NOT EXISTS idx_playtime_world_progress_child
  ON playtime_world_progress(child_id, occurred_at);

-- No CHECK on item_id: the catalog lives in code and is expected to grow.

CREATE TABLE IF NOT EXISTS playtime_world_customization (
  child_id INTEGER PRIMARY KEY REFERENCES child_profiles(id) ON DELETE CASCADE,
  choices_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS playtime_world_reset_audit (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  -- NOT NULL on purpose: a destructive write is never anonymous. No foreign key, as in
  -- care_plan_replace_audit: the actor is often not the child's owner (a linked therapist), and the
  -- record must outlive that account without blocking its deletion.
  actor_user_id INTEGER NOT NULL,
  prior_item_count INTEGER NOT NULL,
  prior_customization_count INTEGER NOT NULL,
  reset_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- A database that ran an earlier draft of this migration (or drizzle push) has the foreign key.
ALTER TABLE playtime_world_reset_audit
  DROP CONSTRAINT IF EXISTS playtime_world_reset_audit_actor_user_id_fkey;
ALTER TABLE playtime_world_reset_audit
  DROP CONSTRAINT IF EXISTS playtime_world_reset_audit_actor_user_id_users_id_fk;

CREATE INDEX IF NOT EXISTS idx_playtime_world_reset_audit_child
  ON playtime_world_reset_audit(child_id, reset_at);

-- Caregiver boundaries for customization. customization_enabled defaults FALSE so existing
-- children gain nothing implicitly: a caregiver must switch it on before any child-made choice
-- is stored. allowed_customization_ids follows the AU-PLAY-02 allowed-list contract
-- (NULL = all allowed, [] = nothing allowed).
ALTER TABLE playtime_settings
  ADD COLUMN IF NOT EXISTS customization_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE playtime_settings
  ADD COLUMN IF NOT EXISTS allowed_customization_ids JSONB;

COMMIT;
