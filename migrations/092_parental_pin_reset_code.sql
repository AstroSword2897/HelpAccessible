-- PIN-1 (docs/backlog/PIN-1-forgot-pin-email-reset.md): "Forgot your PIN?" emails a one-time code that sets a new
-- caregiver PIN. The PIN is a one-way hash, so the code (not the PIN) is what the email carries. Only the code's
-- SHA-256 hash is stored, on the caregiver's existing parental_controls row; a code is cleared when used or replaced.
-- Additive and re-runnable.
ALTER TABLE parental_controls ADD COLUMN IF NOT EXISTS pin_reset_code_hash TEXT;
ALTER TABLE parental_controls ADD COLUMN IF NOT EXISTS pin_reset_expires_at TIMESTAMPTZ;
ALTER TABLE parental_controls ADD COLUMN IF NOT EXISTS pin_reset_attempts INTEGER NOT NULL DEFAULT 0;

ALTER TABLE parental_controls DROP CONSTRAINT IF EXISTS parental_controls_pin_reset_attempts_check;
ALTER TABLE parental_controls ADD CONSTRAINT parental_controls_pin_reset_attempts_check
  CHECK (pin_reset_attempts >= 0 AND pin_reset_attempts <= 20);

-- A code and its expiry are set together or not at all.
ALTER TABLE parental_controls DROP CONSTRAINT IF EXISTS parental_controls_pin_reset_pair_check;
ALTER TABLE parental_controls ADD CONSTRAINT parental_controls_pin_reset_pair_check
  CHECK ((pin_reset_code_hash IS NULL) = (pin_reset_expires_at IS NULL));
