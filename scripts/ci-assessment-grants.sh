#!/usr/bin/env bash
# ADR 009: monolith app role can DML assessment.* after schema move.
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"

fail_invariant() {
  echo "grant-smoke FAIL (assessment): $*" >&2
  exit 1
}

if ! command -v psql >/dev/null 2>&1; then
  fail_invariant "psql is required"
fi

# Core assessment tables (059/060) plus psychometrics tables (064).
for tbl in item_bank skill_assessments skill_targets skill_session_logs assessment_responses shadow_scores; do
  if ! psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT to_regclass('assessment.${tbl}')" | grep -q "${tbl}"; then
    fail_invariant "assessment.${tbl} missing — apply migrations 059/060/064"
  fi
done

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE
  app_role name;
BEGIN
  SELECT tableowner INTO app_role
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename = 'child_profiles'
  LIMIT 1;

  IF app_role IS NULL THEN
    RAISE EXCEPTION 'public.child_profiles owner not found';
  END IF;

  IF NOT has_schema_privilege(app_role, 'assessment', 'USAGE') THEN
    RAISE EXCEPTION 'role % lacks USAGE on schema assessment', app_role;
  END IF;

  IF NOT has_table_privilege(app_role, 'assessment.item_bank', 'SELECT') THEN
    RAISE EXCEPTION 'role % lacks SELECT on assessment.item_bank', app_role;
  END IF;

  -- F-008 / P1a: psychometrics capture + shadow tables must be usable by app role.
  IF NOT has_table_privilege(app_role, 'assessment.assessment_responses', 'SELECT') THEN
    RAISE EXCEPTION 'role % lacks SELECT on assessment.assessment_responses', app_role;
  END IF;
  IF NOT has_table_privilege(app_role, 'assessment.assessment_responses', 'INSERT') THEN
    RAISE EXCEPTION 'role % lacks INSERT on assessment.assessment_responses', app_role;
  END IF;
  IF NOT has_table_privilege(app_role, 'assessment.shadow_scores', 'SELECT') THEN
    RAISE EXCEPTION 'role % lacks SELECT on assessment.shadow_scores', app_role;
  END IF;
  IF NOT has_table_privilege(app_role, 'assessment.shadow_scores', 'INSERT') THEN
    RAISE EXCEPTION 'role % lacks INSERT on assessment.shadow_scores', app_role;
  END IF;
END $$;
SQL

echo "grant-smoke OK (assessment schema + responses/shadow_scores)"
