-- Fixture for privilege-guard negative test.
-- Intentionally unauthorized (no dual-write ADR citation in this file).
-- Forms covered: ALL TABLES IN SCHEMA auth, and single-table auth.users.

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA auth TO some_app_role;
GRANT SELECT ON TABLE auth.users TO some_app_role;
