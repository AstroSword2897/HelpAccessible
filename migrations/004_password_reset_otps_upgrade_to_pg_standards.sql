-- Upgrade password_reset_otps if you already ran the older 003 (TIMESTAMP without TZ, no CHECKs).
-- Safe to run once; skip if your table already matches 003_password_reset_otps.sql.

BEGIN;

ALTER TABLE password_reset_otps
  ALTER COLUMN expires_at TYPE TIMESTAMPTZ USING expires_at AT TIME ZONE 'UTC',
  ALTER COLUMN created_at TYPE TIMESTAMPTZ USING COALESCE(created_at, NOW()) AT TIME ZONE 'UTC';

ALTER TABLE password_reset_otps
  ALTER COLUMN created_at SET DEFAULT NOW(),
  ALTER COLUMN created_at SET NOT NULL;

ALTER TABLE password_reset_otps DROP CONSTRAINT IF EXISTS password_reset_otps_attempts_check;
ALTER TABLE password_reset_otps ADD CONSTRAINT password_reset_otps_attempts_check
  CHECK (attempts >= 0 AND attempts <= 20);

ALTER TABLE password_reset_otps DROP CONSTRAINT IF EXISTS password_reset_otps_otp_hash_check;
ALTER TABLE password_reset_otps ADD CONSTRAINT password_reset_otps_otp_hash_check
  CHECK (char_length(otp_hash) = 64);

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_expires_at ON password_reset_otps (expires_at);

COMMENT ON TABLE password_reset_otps IS 'Email verification OTP for password reset; hash-only storage; short TTL.';
COMMENT ON COLUMN password_reset_otps.user_id IS 'FK users(id); one pending OTP row typical per user.';
COMMENT ON COLUMN password_reset_otps.otp_hash IS 'SHA-256 hex (64 chars) of 6-digit OTP.';
COMMENT ON COLUMN password_reset_otps.attempts IS 'Failed verify count; app locks after 5 failures.';
COMMENT ON COLUMN password_reset_otps.expires_at IS 'OTP invalid after this instant (UTC).';
COMMENT ON COLUMN password_reset_otps.created_at IS 'Row creation time (UTC).';

COMMIT;
