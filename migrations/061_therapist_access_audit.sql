-- Therapist read audit log (Phase 3 access control).
CREATE TABLE IF NOT EXISTS therapist_access_log (
  id BIGSERIAL PRIMARY KEY,
  therapist_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  child_id INTEGER NOT NULL,
  route TEXT NOT NULL,
  method TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  request_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_therapist_access_log_therapist_child
  ON therapist_access_log(therapist_id, child_id, occurred_at DESC);
