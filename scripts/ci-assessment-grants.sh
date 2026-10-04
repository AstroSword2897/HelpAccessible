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
-- has_table_privilege() is always true for a superuser, and CI connects as one, so it cannot catch
-- a missing GRANT (AUDIT-2 AUX-AUD-12). This checks the table's actual ACL: an explicit grant to
-- the app role, or ownership (acldefault covers the owner when relacl is NULL). Works for tables and
-- sequences: the SERIAL ids need USAGE on their sequence for an INSERT by a non-superuser role.
CREATE FUNCTION pg_temp.has_explicit_privilege(role_name name, tbl regclass, priv text) RETURNS boolean
LANGUAGE sql STABLE AS $fn$
  SELECT EXISTS (
    SELECT 1
    FROM pg_class c
    CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault((CASE c.relkind WHEN 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))) a
    WHERE c.oid = tbl
      AND a.grantee = (SELECT oid FROM pg_roles WHERE rolname = role_name)
      AND a.privilege_type = priv
  )
$fn$;

DO $$
DECLARE
  app_role name;
  t record;
  p text;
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

  -- Superuser-proof: every assessment table carries an explicit DML grant for the app role.
  FOR t IN SELECT c.oid::regclass AS tbl FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'assessment' AND c.relkind = 'r' ORDER BY c.relname LOOP
    FOREACH p IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
      IF NOT pg_temp.has_explicit_privilege(app_role, t.tbl, p) THEN
        RAISE EXCEPTION 'role % has no explicit % grant on % (fresh single-pass migrations must grant it)', app_role, p, t.tbl;
      END IF;
    END LOOP;
  END LOOP;

  -- Same for sequences: both psychometrics tables use SERIAL ids, so a missing sequence grant makes
  -- every INSERT fail for a non-superuser app role while the table grants still look fine.
  FOR t IN SELECT c.oid::regclass AS tbl FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'assessment' AND c.relkind = 'S' ORDER BY c.relname LOOP
    FOREACH p IN ARRAY ARRAY['USAGE', 'SELECT'] LOOP
      IF NOT pg_temp.has_explicit_privilege(app_role, t.tbl, p) THEN
        RAISE EXCEPTION 'role % has no explicit % grant on sequence % (inserts would fail)', app_role, p, t.tbl;
      END IF;
    END LOOP;
  END LOOP;
END $$;
SQL

echo "grant-smoke OK (assessment schema + explicit DML grants on every assessment table and sequence)"
