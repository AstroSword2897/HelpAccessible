-- Playtime session lifecycle (AU-PLAY-01) + per-child server-authoritative kill switch.

CREATE TABLE IF NOT EXISTS playtime_sessions (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'LOCKED'
    CHECK (state IN ('LOCKED','AVAILABLE','STARTING','ACTIVE','ENDING','COMPLETED')),
  end_reason TEXT
    CHECK (end_reason IS NULL OR end_reason IN ('completion','abandonment','timeout','predictable_ending','flag_disabled')),
  started_at TIMESTAMPTZ,
  last_heartbeat_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS playtime_sessions_child_id_unique ON playtime_sessions(child_id);

-- Server-authoritative per-child Playtime flag. Default TRUE: this hardens gating, it does
-- not silently lock out existing children. Not exposed through the generic child-profile PUT
-- (see api.childProfile.update.input in shared/routes.ts) — a caregiver toggle is AU-PLAY-02.
ALTER TABLE child_profiles ADD COLUMN IF NOT EXISTS playtime_enabled BOOLEAN NOT NULL DEFAULT TRUE;
