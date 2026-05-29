CREATE TABLE IF NOT EXISTS therapist_child_links (
  id              SERIAL PRIMARY KEY,
  therapist_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  child_id        INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  caregiver_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invite_id       INTEGER NOT NULL REFERENCES therapist_invites(id),
  status          TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  granted_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at      TIMESTAMPTZ,
  revoked_by      INTEGER REFERENCES users(id),
  expires_at      TIMESTAMPTZ,
  UNIQUE (therapist_id, child_id)
);

CREATE INDEX IF NOT EXISTS idx_tcl_therapist ON therapist_child_links (therapist_id, status);
CREATE INDEX IF NOT EXISTS idx_tcl_child ON therapist_child_links (child_id, status);
CREATE INDEX IF NOT EXISTS idx_tcl_caregiver ON therapist_child_links (caregiver_id);
