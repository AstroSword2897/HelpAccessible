-- D-1: when the caregiver completed setup for this child (named the child and acknowledged responsibility).
-- Set only by the server (PUT /api/child-profile with acknowledgeSetup: true). Nullable: existing children are asked once.
ALTER TABLE child_profiles ADD COLUMN IF NOT EXISTS setup_acknowledged_at timestamptz;
