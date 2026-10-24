-- Fixture for privilege-guard negative test.
-- Intentionally unauthorized: no ADR citation in this file, and no ADR names this file
-- (ADR-008 §8 names only migrations/077_aac_child_rows_delete_grant.sql).

GRANT SELECT, DELETE ON TABLE aac.tablet_events TO some_app_role;
