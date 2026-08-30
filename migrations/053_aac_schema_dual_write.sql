-- 053_aac_schema_dual_write.sql
-- Backfill public.tablet_events → aac.tablet_events and seed catalog.
-- RFC: docs/adr/008-aac-schema-dual-write.md
-- Operator: enable AAC_SCHEMA_DUAL_WRITE after apply; verify with
--   npm run check:aac-dual-write-consistency

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_aac_svc') THEN
    CREATE ROLE auxel_aac_svc LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

GRANT USAGE ON SCHEMA aac TO auxel_aac_svc;
GRANT SELECT, INSERT, UPDATE ON TABLE aac.boards TO auxel_aac_svc;
GRANT SELECT, INSERT, UPDATE ON TABLE aac.tiles TO auxel_aac_svc;
GRANT SELECT, INSERT, UPDATE ON TABLE aac.phrases TO auxel_aac_svc;
GRANT SELECT, INSERT, UPDATE ON TABLE aac.child_board_settings TO auxel_aac_svc;
GRANT SELECT, INSERT, UPDATE ON TABLE aac.tablet_events TO auxel_aac_svc;
GRANT SELECT, USAGE ON SEQUENCE aac.phrases_id_seq TO auxel_aac_svc;
GRANT SELECT, USAGE ON SEQUENCE aac.tablet_events_id_seq TO auxel_aac_svc;

-- Monolith dual-write role (app) — ADR 008 exception, same idea as ADR 002.
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = current_user) THEN
    EXECUTE format('GRANT USAGE ON SCHEMA aac TO %I', current_user);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA aac TO %I', current_user);
  END IF;
END $$;

SELECT pg_advisory_lock(53053053);

INSERT INTO aac.tablet_events (
  id, child_id, client_event_id, event_type, payload, occurred_at, received_at, catalog_version
)
SELECT
  id, child_id, client_event_id, event_type, payload, occurred_at, received_at,
  COALESCE(payload->>'catalogVersion', payload->>'catalog_version')
FROM public.tablet_events
ON CONFLICT DO NOTHING;

SELECT pg_advisory_unlock(53053053);
