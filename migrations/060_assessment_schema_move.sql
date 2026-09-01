-- RFC: docs/adr/009-assessment-schema-extraction.md
-- ADR 009: Move skill assessment tables into assessment schema.
-- Cross-schema FK to public.child_profiles is allowed in PostgreSQL.

-- skill_assessments was Drizzle-only in public; ensure it exists before SET SCHEMA on fresh CI DBs.
DO $$
BEGIN
  IF to_regclass('public.skill_assessments') IS NULL
     AND to_regclass('assessment.skill_assessments') IS NULL THEN
    CREATE TABLE public.skill_assessments (
      id SERIAL PRIMARY KEY,
      child_id INTEGER NOT NULL,
      domain_scores JSONB NOT NULL,
      support_level INTEGER NOT NULL,
      recommended_complexity INTEGER NOT NULL DEFAULT 1,
      free_response_data JSONB,
      ai_summary TEXT,
      completed_at TIMESTAMPTZ DEFAULT NOW()
    );
  END IF;
END $$;

ALTER TABLE IF EXISTS public.skill_assessments SET SCHEMA assessment;
ALTER TABLE IF EXISTS public.skill_targets SET SCHEMA assessment;
ALTER TABLE IF EXISTS public.skill_session_logs SET SCHEMA assessment;

DO $$
BEGIN
  IF to_regclass('assessment.skill_assessments') IS NOT NULL THEN
    ALTER TABLE assessment.skill_assessments OWNER TO auxel_assessment;
    CREATE INDEX IF NOT EXISTS idx_skill_assessments_child_id ON assessment.skill_assessments(child_id);
    CREATE INDEX IF NOT EXISTS idx_skill_assessments_completed_at ON assessment.skill_assessments(completed_at);
  END IF;
  IF to_regclass('assessment.skill_targets') IS NOT NULL THEN
    ALTER TABLE assessment.skill_targets OWNER TO auxel_assessment;
  END IF;
  IF to_regclass('assessment.skill_session_logs') IS NOT NULL THEN
    ALTER TABLE assessment.skill_session_logs OWNER TO auxel_assessment;
  END IF;
END $$;

-- Monolith app role (owner of public tables) needs DML during transition window.
DO $$
DECLARE
  app_role TEXT;
BEGIN
  SELECT tableowner INTO app_role
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename = 'child_profiles'
  LIMIT 1;

  IF app_role IS NOT NULL THEN
    EXECUTE format('GRANT USAGE ON SCHEMA assessment TO %I', app_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA assessment TO %I', app_role);
    EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA assessment TO %I', app_role);
  END IF;
END $$;
