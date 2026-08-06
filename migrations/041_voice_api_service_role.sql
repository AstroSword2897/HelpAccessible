-- 041_voice_api_service_role.sql
-- Login role for the standalone voice-api service, scoped to the voice schema only.
-- Apply as superuser / DB owner after 035 and 040.
-- RFC: docs/adr/003-voice-schema-dual-write.md, exit criterion 7
-- ("The voice-api service can read the shadow schema with its restricted role.")
--
-- auxel_voice (created by 035) is NOLOGIN and owns every table in the voice
-- schema (040). Granting membership in auxel_voice to a LOGIN role gives that
-- role the owner's implicit privileges on the voice schema and nothing else —
-- migration 035 already revoked ALL on schema public from auxel_voice, so
-- this role inherits that restriction too. Idempotent: safe to re-apply.
--
-- This migration does not set a password. Operators must run, out of band
-- (never committed to git):
--   ALTER ROLE auxel_voice_service WITH PASSWORD '<secret-manager-value>';
-- before pointing VOICE_API_DATABASE_URL at this role.

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_voice_service') THEN
    CREATE ROLE auxel_voice_service LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END $$;

GRANT auxel_voice TO auxel_voice_service;

-- auxel_voice_service inherits exactly auxel_voice's schema-level grants
-- (USAGE + CREATE on voice, per 035) and table-level grants (per 040).
-- The CREATE grant is unused by the application; only migrations run as the
-- database owner should create new objects in the voice schema.
