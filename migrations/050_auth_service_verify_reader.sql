-- 050_auth_service_verify_reader.sql
-- SELECT-only LOGIN role for auth-service session verification.
-- Apply as superuser / DB owner after 035 and 039.
-- RFC: docs/adr/003-auth-service-verify-reader.md
--
-- Grants (table-and-operation list — no schema-wide DML):
--   auth.users            SELECT
--   auth.sessions         SELECT
--   auth.users_id_seq     SELECT, USAGE
--   auth.sessions_id_seq  SELECT, USAGE
--   schema auth           USAGE
-- No INSERT/UPDATE/DELETE. No grants on public. Password is not set here
-- (secrets manager / ALTER ROLE … PASSWORD outside git).

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_auth_svc') THEN
    CREATE ROLE auxel_auth_svc LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

GRANT USAGE ON SCHEMA auth TO auxel_auth_svc;
GRANT SELECT ON TABLE auth.users TO auxel_auth_svc;
GRANT SELECT ON TABLE auth.sessions TO auxel_auth_svc;
GRANT SELECT, USAGE ON SEQUENCE auth.users_id_seq TO auxel_auth_svc;
GRANT SELECT, USAGE ON SEQUENCE auth.sessions_id_seq TO auxel_auth_svc;

REVOKE ALL ON SCHEMA public FROM auxel_auth_svc;
