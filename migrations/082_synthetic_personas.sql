-- 082: synthetic-monitoring personas for the V1 journeys (plan 1.3a, 1.3d;
-- docs/backlog/SYN-2-synthetic-personas.md).
--   therapist   a therapist account linked to a pool caregiver's child (read-only journey checks)
--   disposable  a caregiver account made for one run and deleted by the delete_account journey
-- Widening only: every existing row still satisfies the check, and an older app never writes the new values.
ALTER TABLE synthetic_accounts DROP CONSTRAINT IF EXISTS synthetic_accounts_persona_check;
ALTER TABLE synthetic_accounts
  ADD CONSTRAINT synthetic_accounts_persona_check
  CHECK (persona IN ('new_caregiver', 'returning', 'power_user', 'therapist', 'disposable'));
