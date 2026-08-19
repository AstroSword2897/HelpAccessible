-- Phase 3: human review queue only. Do not create a second similarly named events table.

CREATE TABLE IF NOT EXISTS instructional_review_queue (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_instructional_review_queue_child_status
  ON instructional_review_queue (child_id, status);
