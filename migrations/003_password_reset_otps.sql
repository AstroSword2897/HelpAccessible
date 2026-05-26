-- password_reset_otps: PostgreSQL-oriented (TIMESTAMPTZ, CHECK, indexes, COMMENT)
-- Application OTP TTL is 2 minutes (see server/security/passwordResetConstants.ts).

CREATE TABLE IF NOT EXISTS password_reset_otps (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  otp_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT password_reset_otps_attempts_check CHECK (attempts >= 0 AND attempts <= 20),
  CONSTRAINT password_reset_otps_otp_hash_check CHECK (char_length(otp_hash) = 64)
);

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_user_id ON password_reset_otps(user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_otps_expires_at ON password_reset_otps(expires_at);

COMMENT ON TABLE password_reset_otps IS 'Email verification OTP for password reset; hash-only storage; short TTL.';
COMMENT ON COLUMN password_reset_otps.user_id IS 'FK users(id); one pending OTP row typical per user.';
COMMENT ON COLUMN password_reset_otps.otp_hash IS 'SHA-256 hex (64 chars) of 6-digit OTP.';
COMMENT ON COLUMN password_reset_otps.attempts IS 'Failed verify count; app locks after 5 failures.';
COMMENT ON COLUMN password_reset_otps.expires_at IS 'OTP invalid after this instant (UTC).';
COMMENT ON COLUMN password_reset_otps.created_at IS 'Row creation time (UTC).';
