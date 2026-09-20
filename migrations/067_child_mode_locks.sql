-- Child-mode session lock (AU-PLAY-01). Scoped to a single session/device (keyed by a hash of
-- the session cookie token), not to the caregiver's account or the child, so a caregiver on a
-- different device is never locked out while a tablet is mid-Playtime.

CREATE TABLE IF NOT EXISTS child_mode_locks (
  id SERIAL PRIMARY KEY,
  token_hash TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS child_mode_locks_token_hash_unique ON child_mode_locks(token_hash);
