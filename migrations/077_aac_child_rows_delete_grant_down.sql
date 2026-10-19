-- Down migration for 077_aac_child_rows_delete_grant.sql. After this, account deletion fails on a
-- non-superuser app role while aac.tablet_events exists; revert the S3-4 code first.

DO $$
DECLARE
  app_role TEXT;
BEGIN
  SELECT tableowner INTO app_role
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename = 'child_profiles'
  LIMIT 1;
  -- An owner had DELETE before 077; revoking it would take away more than 077 gave.
  IF app_role IS NOT NULL AND to_regclass('aac.tablet_events') IS NOT NULL
     AND app_role <> (SELECT tableowner FROM pg_tables WHERE schemaname = 'aac' AND tablename = 'tablet_events') THEN
    EXECUTE format('REVOKE SELECT, DELETE ON TABLE aac.tablet_events, aac.child_board_settings FROM %I', app_role);
  END IF;
END $$;
