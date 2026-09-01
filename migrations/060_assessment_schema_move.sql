-- ADR 009: Move skill assessment tables into assessment schema.
-- Cross-schema FK to public.child_profiles is allowed in PostgreSQL.

ALTER TABLE IF EXISTS public.skill_assessments SET SCHEMA assessment;
ALTER TABLE IF EXISTS public.skill_targets SET SCHEMA assessment;
ALTER TABLE IF EXISTS public.skill_session_logs SET SCHEMA assessment;

ALTER TABLE assessment.skill_assessments OWNER TO auxel_assessment;
ALTER TABLE assessment.skill_targets OWNER TO auxel_assessment;
ALTER TABLE assessment.skill_session_logs OWNER TO auxel_assessment;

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
