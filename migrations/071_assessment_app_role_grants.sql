-- 071: monolith app role DML on every assessment table (AUDIT-2 AUX-AUD-12).
-- RFC: docs/adr/009-assessment-schema-extraction.md (decision 5: monolith app role USAGE + DML on assessment)
--
-- 060 grants the app role (owner of public.child_profiles) DML on ALL TABLES IN SCHEMA assessment
-- that exist at that point. 064 later creates assessment.assessment_responses and
-- assessment.shadow_scores (owned by auxel_assessment) without granting the app role, so on a fresh
-- single pass those grants only appeared if 060 happened to be re-run. The monolith writes both
-- tables (server/storage/db/assessment.ts). A superuser app role hides this; a non-superuser one
-- gets "permission denied" on assessment submission.
--
-- Idempotent: GRANT is a no-op when already granted.
DO $$
DECLARE
  app_role TEXT;
BEGIN
  SELECT tableowner INTO app_role
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename = 'child_profiles'
  LIMIT 1;

  IF app_role IS NOT NULL AND EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'assessment') THEN
    EXECUTE format('GRANT USAGE ON SCHEMA assessment TO %I', app_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA assessment TO %I', app_role);
    EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA assessment TO %I', app_role);
  END IF;
END $$;
