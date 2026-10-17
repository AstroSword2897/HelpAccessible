-- 077: the monolith app role may DELETE the account's rows in the two child-keyed aac tables (S3-4).
-- Ticket: docs/backlog/S3-4-deletion-gaps.md §2.1. Owner decision 2026-10-15: the main app deletes them
-- in the account-deletion transaction; no other aac table and no other schema gets a DELETE grant.
-- Governance: docs/adr/008-aac-schema-dual-write.md §8 (the privilege guard requires this citation).
--
-- 053 copies every Talk tap into aac.tablet_events and grants the role that ran it INSERT/UPDATE only,
-- so a non-superuser app role cannot delete them and deleted accounts kept their tap text. A DELETE with
-- a WHERE clause also needs SELECT on the table, so both are granted.
-- The app role is the owner of public.child_profiles, as in 071. Partitions of aac.tablet_events are
-- reached through the parent, which is where the privilege is checked.
--
-- Idempotent: GRANT is a no-op when already granted; skipped where aac (052) was never applied.
DO $$
DECLARE
  app_role TEXT;
BEGIN
  SELECT tableowner INTO app_role
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename = 'child_profiles'
  LIMIT 1;
  IF app_role IS NOT NULL
     AND to_regclass('aac.tablet_events') IS NOT NULL
     AND to_regclass('aac.child_board_settings') IS NOT NULL THEN
    EXECUTE format('GRANT USAGE ON SCHEMA aac TO %I', app_role);
    EXECUTE format('GRANT SELECT, DELETE ON TABLE aac.tablet_events, aac.child_board_settings TO %I', app_role);
  END IF;
END $$;
