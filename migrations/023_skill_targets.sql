-- Skip when Drizzle has already created assessment.skill_targets (fresh CI / new installs).
DO $outer$
BEGIN
  IF to_regclass('assessment.skill_targets') IS NOT NULL THEN
    RAISE NOTICE 'Skipping 023: assessment.skill_targets already present';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS skill_targets (
    id SERIAL PRIMARY KEY,
    child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    label TEXT NOT NULL,
    mastery_criteria_json JSONB NOT NULL DEFAULT '{"consecutiveSessions":3,"accuracyThreshold":0.8,"promptLevel":"partial"}'::jsonb,
    maintained_since TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    archived_at TIMESTAMPTZ
  );

  CREATE INDEX IF NOT EXISTS idx_skill_targets_child_id ON skill_targets(child_id);
END $outer$;
