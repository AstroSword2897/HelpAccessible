-- 035_service_schemas_and_roles.sql
-- Reserve empty Postgres schemas + NOLOGIN roles for future service extraction.
-- Apply as superuser / DB owner only. Does NOT move tables out of public.
-- Role creation uses DO $$ … pg_roles … (roles do not support IF NOT EXISTS).
-- Idempotent: safe to re-apply (CI migration-validate applies this file twice).

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_auth') THEN
    CREATE ROLE auxel_auth NOLOGIN;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_aac') THEN
    CREATE ROLE auxel_aac NOLOGIN;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_voice') THEN
    CREATE ROLE auxel_voice NOLOGIN;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_assessment') THEN
    CREATE ROLE auxel_assessment NOLOGIN;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_personalization') THEN
    CREATE ROLE auxel_personalization NOLOGIN;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_analytics') THEN
    CREATE ROLE auxel_analytics NOLOGIN;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_crisis') THEN
    CREATE ROLE auxel_crisis NOLOGIN;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_mlplatform') THEN
    CREATE ROLE auxel_mlplatform NOLOGIN;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth AUTHORIZATION auxel_auth;
CREATE SCHEMA IF NOT EXISTS aac AUTHORIZATION auxel_aac;
CREATE SCHEMA IF NOT EXISTS voice AUTHORIZATION auxel_voice;
CREATE SCHEMA IF NOT EXISTS assessment AUTHORIZATION auxel_assessment;
CREATE SCHEMA IF NOT EXISTS personalization AUTHORIZATION auxel_personalization;
CREATE SCHEMA IF NOT EXISTS analytics AUTHORIZATION auxel_analytics;
CREATE SCHEMA IF NOT EXISTS crisis AUTHORIZATION auxel_crisis;
CREATE SCHEMA IF NOT EXISTS mlplatform AUTHORIZATION auxel_mlplatform;

GRANT USAGE, CREATE ON SCHEMA auth TO auxel_auth;
GRANT USAGE, CREATE ON SCHEMA aac TO auxel_aac;
GRANT USAGE, CREATE ON SCHEMA voice TO auxel_voice;
GRANT USAGE, CREATE ON SCHEMA assessment TO auxel_assessment;
GRANT USAGE, CREATE ON SCHEMA personalization TO auxel_personalization;
GRANT USAGE, CREATE ON SCHEMA analytics TO auxel_analytics;
GRANT USAGE, CREATE ON SCHEMA crisis TO auxel_crisis;
GRANT USAGE, CREATE ON SCHEMA mlplatform TO auxel_mlplatform;

REVOKE ALL ON SCHEMA public FROM auxel_auth;
REVOKE ALL ON SCHEMA public FROM auxel_aac;
REVOKE ALL ON SCHEMA public FROM auxel_voice;
REVOKE ALL ON SCHEMA public FROM auxel_assessment;
REVOKE ALL ON SCHEMA public FROM auxel_personalization;
REVOKE ALL ON SCHEMA public FROM auxel_analytics;
REVOKE ALL ON SCHEMA public FROM auxel_crisis;
REVOKE ALL ON SCHEMA public FROM auxel_mlplatform;

ALTER DEFAULT PRIVILEGES IN SCHEMA auth GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO auxel_auth;
ALTER DEFAULT PRIVILEGES IN SCHEMA aac GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO auxel_aac;
ALTER DEFAULT PRIVILEGES IN SCHEMA voice GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO auxel_voice;
ALTER DEFAULT PRIVILEGES IN SCHEMA assessment GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO auxel_assessment;
ALTER DEFAULT PRIVILEGES IN SCHEMA personalization GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO auxel_personalization;
ALTER DEFAULT PRIVILEGES IN SCHEMA analytics GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO auxel_analytics;
ALTER DEFAULT PRIVILEGES IN SCHEMA crisis GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO auxel_crisis;
ALTER DEFAULT PRIVILEGES IN SCHEMA mlplatform GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO auxel_mlplatform;
