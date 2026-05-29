ALTER TABLE users
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'caregiver'
    CHECK (role IN ('caregiver', 'therapist')),
  ADD COLUMN IF NOT EXISTS display_title TEXT,
  ADD COLUMN IF NOT EXISTS organization TEXT;

CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);

CREATE TABLE IF NOT EXISTS therapist_invites (
  id              SERIAL PRIMARY KEY,
  token           TEXT NOT NULL UNIQUE,
  token_hash      TEXT NOT NULL UNIQUE,
  caregiver_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  child_id        INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  invitee_email   TEXT NOT NULL,
  therapist_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status          TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at      TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '72 hours',
  accepted_at     TIMESTAMPTZ,
  revoked_at      TIMESTAMPTZ,
  revoked_by      INTEGER REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_ti_caregiver ON therapist_invites (caregiver_id);
CREATE INDEX IF NOT EXISTS idx_ti_child ON therapist_invites (child_id);
CREATE INDEX IF NOT EXISTS idx_ti_token_hash ON therapist_invites (token_hash);
