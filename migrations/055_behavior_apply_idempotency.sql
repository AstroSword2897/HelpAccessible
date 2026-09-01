-- 055: Apply idempotency + per-child pipeline cache revision
CREATE TABLE IF NOT EXISTS behavior_apply_idempotency (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (child_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_bai_applied_at ON behavior_apply_idempotency (applied_at);

ALTER TABLE child_profiles
  ADD COLUMN IF NOT EXISTS behavior_data_revision BIGINT NOT NULL DEFAULT 0;
