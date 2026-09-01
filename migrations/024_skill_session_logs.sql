-- Skip when Drizzle has already created assessment.skill_session_logs (fresh CI / new installs).
DO $outer$
BEGIN
  IF to_regclass('assessment.skill_session_logs') IS NOT NULL THEN
    RAISE NOTICE 'Skipping 024: assessment.skill_session_logs already present';
    RETURN;
  END IF;

  CREATE TABLE IF NOT EXISTS skill_session_logs (
    id SERIAL PRIMARY KEY,
    child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
    skill_target_id INTEGER NOT NULL REFERENCES skill_targets(id) ON DELETE CASCADE,
    occurred_at TIMESTAMPTZ NOT NULL,
    prompt_level TEXT NOT NULL DEFAULT 'full',
    response_correct BOOLEAN NOT NULL,
    setting_familiarity TEXT NOT NULL DEFAULT 'known',
    person_familiarity TEXT NOT NULL DEFAULT 'known',
    reinforcer_used TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE INDEX IF NOT EXISTS idx_skill_session_logs_child_id ON skill_session_logs(child_id);
  CREATE INDEX IF NOT EXISTS idx_skill_session_logs_target_id ON skill_session_logs(skill_target_id);
END $outer$;
