-- Phase 4: per-child consented instructional pilot opt-in (default off).

ALTER TABLE child_profiles
  ADD COLUMN IF NOT EXISTS instructional_pilot_opt_in BOOLEAN NOT NULL DEFAULT FALSE;
