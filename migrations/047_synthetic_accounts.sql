-- Synthetic user leases (staging only). Isolation is email domain + this table.

CREATE TABLE IF NOT EXISTS synthetic_accounts (
  id SERIAL PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  persona TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'staging',
  status TEXT NOT NULL DEFAULT 'idle',
  lease_until TIMESTAMPTZ,
  last_run_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT synthetic_accounts_persona_check CHECK (persona IN ('new_caregiver', 'returning', 'power_user')),
  CONSTRAINT synthetic_accounts_status_check CHECK (status IN ('idle', 'leased', 'failed', 'quarantine')),
  CONSTRAINT synthetic_accounts_public_id_check CHECK (public_id ~ '^SU-[0-9]{3}$')
);

CREATE INDEX IF NOT EXISTS idx_synthetic_accounts_persona_status
  ON synthetic_accounts (persona, status, lease_until);
CREATE UNIQUE INDEX IF NOT EXISTS synthetic_accounts_user_id_unique
  ON synthetic_accounts (user_id);
