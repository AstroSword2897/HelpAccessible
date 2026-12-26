-- Rollback for 092: drops the forgot-PIN code columns. Any outstanding code is lost (it lasts 2 minutes anyway);
-- PINs, lock settings and failed-attempt counts are untouched.
ALTER TABLE parental_controls DROP CONSTRAINT IF EXISTS parental_controls_pin_reset_pair_check;
ALTER TABLE parental_controls DROP CONSTRAINT IF EXISTS parental_controls_pin_reset_attempts_check;
ALTER TABLE parental_controls DROP COLUMN IF EXISTS pin_reset_attempts;
ALTER TABLE parental_controls DROP COLUMN IF EXISTS pin_reset_expires_at;
ALTER TABLE parental_controls DROP COLUMN IF EXISTS pin_reset_code_hash;
