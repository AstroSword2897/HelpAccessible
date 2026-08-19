-- Phase 0: append-only instructional permission log. Do not reuse the adaptive events table name.
-- Decisions stay off the Redis outbox / mlplatform.events_raw.

CREATE TABLE IF NOT EXISTS instructional_decisions (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  decision JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_instructional_decisions_child_created
  ON instructional_decisions (child_id, created_at DESC);

INSERT INTO data_retention_policies (domain, privacy_class, retain_days, description)
VALUES
  ('instructional_decisions', 'behavioral', 365, 'Instructional safety decision log (append-only)'),
  ('instructional_review_queue', 'behavioral', 365, 'Human review queue; open rows never auto-delete')
ON CONFLICT (domain, privacy_class) DO NOTHING;
