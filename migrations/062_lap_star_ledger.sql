-- Learn & Play star ledger (durable reward tracking).
CREATE TABLE IF NOT EXISTS lap_star_ledger (
  id BIGSERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lap_star_ledger_child ON lap_star_ledger(child_id, occurred_at DESC);
