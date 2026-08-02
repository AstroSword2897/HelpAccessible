#!/usr/bin/env bash
# After 039 is applied, assert the owner of public.users can DML auth.* and use sequences.
# Requires DATABASE_URL (same role used by drizzle push / app).
# Invariant: dual-write app role must have USAGE + DML + sequence rights on auth shadow tables.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
: "${DATABASE_URL:?DATABASE_URL is required}"

fail_invariant() {
  echo "grant-smoke FAIL (auth dual-write): $*" >&2
  echo "  → invariant: owner of public.users must INSERT/UPDATE/DELETE auth.* and use sequences (ADR 002 / migration 039)." >&2
  exit 1
}

if ! command -v psql >/dev/null 2>&1; then
  fail_invariant "psql is required"
fi

if ! psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "SELECT to_regclass('auth.users')" | grep -q users; then
  fail_invariant "auth.users missing — apply migrations/039_auth_schema_dual_write.sql"
fi

if psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE
  app_role name;
  got int;
BEGIN
  SELECT tableowner INTO app_role
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename = 'users';

  IF app_role IS NULL THEN
    RAISE EXCEPTION 'public.users owner not found';
  END IF;

  IF NOT has_schema_privilege(app_role, 'auth', 'USAGE') THEN
    RAISE EXCEPTION 'role % lacks USAGE on schema auth', app_role;
  END IF;

  IF NOT has_table_privilege(app_role, 'auth.users', 'INSERT')
     OR NOT has_table_privilege(app_role, 'auth.users', 'UPDATE')
     OR NOT has_table_privilege(app_role, 'auth.users', 'DELETE')
     OR NOT has_table_privilege(app_role, 'auth.users', 'SELECT') THEN
    RAISE EXCEPTION 'role % lacks DML on auth.users', app_role;
  END IF;

  IF NOT has_table_privilege(app_role, 'auth.sessions', 'INSERT')
     OR NOT has_table_privilege(app_role, 'auth.therapist_invites', 'INSERT')
     OR NOT has_table_privilege(app_role, 'auth.therapist_child_links', 'INSERT') THEN
    RAISE EXCEPTION 'role % lacks INSERT on auth shadow tables', app_role;
  END IF;

  PERFORM setval(pg_get_serial_sequence('auth.users', 'id'),
                 GREATEST(COALESCE((SELECT MAX(id) FROM auth.users), 1), 1), true);
  INSERT INTO auth.users (email, password_hash, name, role)
  VALUES ('__grant_smoke_' || floor(extract(epoch from now()))::text || '@example.invalid',
          'x', 'GrantSmoke', 'caregiver')
  RETURNING id INTO got;

  UPDATE auth.users SET name = 'GrantSmokeUpdated' WHERE id = got;
  DELETE FROM auth.users WHERE id = got;

  RAISE NOTICE 'auth dual-write grants OK for role %', app_role;
END $$;
SQL
then
  echo "grant-smoke OK (auth dual-write DML + sequences)"
else
  status=$?
  fail_invariant "DML or sequence privilege check failed for owner of public.users (psql exit $status)"
fi
