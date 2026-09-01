-- Optional performance indexes. Run after npm run db:push.
-- Safe to run multiple times (IF NOT EXISTS used where supported).

CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

CREATE INDEX IF NOT EXISTS idx_child_profiles_user_id ON child_profiles(user_id);

CREATE INDEX IF NOT EXISTS idx_session_logs_child_id ON session_logs(child_id);
CREATE INDEX IF NOT EXISTS idx_session_logs_created_at ON session_logs(created_at);

-- skill_assessments may live in public (legacy) or assessment (Drizzle push on fresh DB).
DO $$
BEGIN
  IF to_regclass('public.skill_assessments') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_skill_assessments_child_id ON public.skill_assessments(child_id);
    CREATE INDEX IF NOT EXISTS idx_skill_assessments_completed_at ON public.skill_assessments(completed_at);
  ELSIF to_regclass('assessment.skill_assessments') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_skill_assessments_child_id ON assessment.skill_assessments(child_id);
    CREATE INDEX IF NOT EXISTS idx_skill_assessments_completed_at ON assessment.skill_assessments(completed_at);
  END IF;
END $$;
