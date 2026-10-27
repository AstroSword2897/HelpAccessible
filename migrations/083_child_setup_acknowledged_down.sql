-- D-1 rollback: drop the setup record (the app then asks every caregiver to set up again).
ALTER TABLE child_profiles DROP COLUMN IF EXISTS setup_acknowledged_at;
