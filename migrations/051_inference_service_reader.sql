-- 051_inference_service_reader.sql
-- SELECT-only LOGIN role for inference-service feature reads.
-- docs/adr/007-inference-service-reader.md
-- Apply as superuser / DB owner after 036–038.
--
-- Grants:
--   schema mlplatform              USAGE
--   mlplatform.feature_values_raw  SELECT
--   mlplatform.dataset_versions    SELECT
-- No INSERT/UPDATE/DELETE. No grants on public.

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_inf_svc') THEN
    CREATE ROLE auxel_inf_svc LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

GRANT USAGE ON SCHEMA mlplatform TO auxel_inf_svc;
GRANT SELECT ON TABLE mlplatform.feature_values_raw TO auxel_inf_svc;
GRANT SELECT ON TABLE mlplatform.dataset_versions TO auxel_inf_svc;

REVOKE ALL ON SCHEMA public FROM auxel_inf_svc;
