-- Down migration for 082 (development only). Fails while therapist or disposable rows exist: delete those
-- accounts first (the disposable ones through account deletion).
ALTER TABLE synthetic_accounts DROP CONSTRAINT IF EXISTS synthetic_accounts_persona_check;
ALTER TABLE synthetic_accounts
  ADD CONSTRAINT synthetic_accounts_persona_check
  CHECK (persona IN ('new_caregiver', 'returning', 'power_user'));
