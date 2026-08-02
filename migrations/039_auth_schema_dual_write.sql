-- 039_auth_schema_dual_write.sql
-- Shadow identity tables in auth schema for dual-write transition window.
-- Apply as superuser / DB owner after 035. Requires schema auth + role auxel_auth.
-- RFC: docs/adr/002-auth-schema-dual-write.md
--
-- CONSTRAINT / INDEX CHECKLIST (mirrored from shared/schema.ts + 016/017, minus FKs into public):
-- auth.users:
--   PK(id), UNIQUE(email), DEFAULT name='Caregiver', DEFAULT role='caregiver',
--   CHECK role IN ('caregiver','therapist'),
--   indexes: auth_idx_users_email, auth_idx_users_role
-- auth.sessions:
--   PK(id), UNIQUE(token), FK user_id -> auth.users(id),
--   indexes: auth_sessions_token_unique, auth_idx_sessions_token, auth_idx_sessions_user_id, auth_idx_sessions_expires_at
-- auth.therapist_invites:
--   PK(id), UNIQUE(token), UNIQUE(token_hash),
--   DEFAULT status='pending', CHECK status IN ('pending','accepted','revoked','expired'),
--   DEFAULT created_at=NOW(), DEFAULT expires_at=NOW()+72h,
--   soft ints: caregiver_id, child_id, therapist_id, revoked_by (no cross-schema FK),
--   indexes: auth_idx_ti_caregiver, auth_idx_ti_child, auth_idx_ti_token_hash
-- auth.therapist_child_links:
--   PK(id), UNIQUE(therapist_id, child_id),
--   DEFAULT status='active', CHECK status IN ('active','revoked'),
--   DEFAULT granted_at=NOW(),
--   soft ints: therapist_id, child_id, caregiver_id, invite_id, revoked_by,
--   indexes: auth_idx_tcl_therapist, auth_idx_tcl_child, auth_idx_tcl_caregiver
--
-- Operator sequence: enable AUTH_SCHEMA_DUAL_WRITE → apply this migration (advisory-locked backfill)
-- → re-run delta / verify consistency (scripts/check-auth-dual-write-consistency.ts).

CREATE TABLE IF NOT EXISTS auth.users (
  id              SERIAL PRIMARY KEY,
  email           TEXT NOT NULL UNIQUE,
  password_hash   TEXT NOT NULL,
  name            TEXT NOT NULL DEFAULT 'Caregiver',
  role            TEXT NOT NULL DEFAULT 'caregiver'
    CHECK (role IN ('caregiver', 'therapist')),
  display_title   TEXT,
  organization    TEXT,
  created_at      TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS auth_idx_users_email ON auth.users (email);
CREATE INDEX IF NOT EXISTS auth_idx_users_role ON auth.users (role);

CREATE TABLE IF NOT EXISTS auth.sessions (
  id              SERIAL PRIMARY KEY,
  user_id         INTEGER NOT NULL REFERENCES auth.users(id),
  token           TEXT NOT NULL,
  expires_at      TIMESTAMP NOT NULL,
  created_at      TIMESTAMP DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS auth_sessions_token_unique ON auth.sessions (token);
CREATE INDEX IF NOT EXISTS auth_idx_sessions_token ON auth.sessions (token);
CREATE INDEX IF NOT EXISTS auth_idx_sessions_user_id ON auth.sessions (user_id);
CREATE INDEX IF NOT EXISTS auth_idx_sessions_expires_at ON auth.sessions (expires_at);

CREATE TABLE IF NOT EXISTS auth.therapist_invites (
  id              SERIAL PRIMARY KEY,
  token           TEXT NOT NULL UNIQUE,
  token_hash      TEXT NOT NULL UNIQUE,
  caregiver_id    INTEGER NOT NULL,
  child_id        INTEGER NOT NULL,
  invitee_email   TEXT NOT NULL,
  therapist_id    INTEGER,
  status          TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at      TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '72 hours',
  accepted_at     TIMESTAMPTZ,
  revoked_at      TIMESTAMPTZ,
  revoked_by      INTEGER
);

CREATE INDEX IF NOT EXISTS auth_idx_ti_caregiver ON auth.therapist_invites (caregiver_id);
CREATE INDEX IF NOT EXISTS auth_idx_ti_child ON auth.therapist_invites (child_id);
CREATE INDEX IF NOT EXISTS auth_idx_ti_token_hash ON auth.therapist_invites (token_hash);

CREATE TABLE IF NOT EXISTS auth.therapist_child_links (
  id              SERIAL PRIMARY KEY,
  therapist_id    INTEGER NOT NULL,
  child_id        INTEGER NOT NULL,
  caregiver_id    INTEGER NOT NULL,
  invite_id       INTEGER NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  granted_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at      TIMESTAMPTZ,
  revoked_by      INTEGER,
  expires_at      TIMESTAMPTZ,
  UNIQUE (therapist_id, child_id)
);

CREATE INDEX IF NOT EXISTS auth_idx_tcl_therapist ON auth.therapist_child_links (therapist_id, status);
CREATE INDEX IF NOT EXISTS auth_idx_tcl_child ON auth.therapist_child_links (child_id, status);
CREATE INDEX IF NOT EXISTS auth_idx_tcl_caregiver ON auth.therapist_child_links (caregiver_id);

ALTER TABLE auth.users OWNER TO auxel_auth;
ALTER TABLE auth.sessions OWNER TO auxel_auth;
ALTER TABLE auth.therapist_invites OWNER TO auxel_auth;
ALTER TABLE auth.therapist_child_links OWNER TO auxel_auth;

GRANT SELECT, INSERT, UPDATE, DELETE ON auth.users TO auxel_auth;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth.sessions TO auxel_auth;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth.therapist_invites TO auxel_auth;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth.therapist_child_links TO auxel_auth;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA auth TO auxel_auth;

-- Temporary dual-write grants to the monolith app role (owner of public.users).
-- ADR: docs/adr/002-auth-schema-dual-write.md
DO $$
DECLARE
  app_role name;
BEGIN
  SELECT tableowner INTO app_role
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename = 'users';

  IF app_role IS NULL THEN
    RAISE NOTICE '039: public.users not found — skipping app dual-write grants';
    RETURN;
  END IF;

  EXECUTE format('GRANT USAGE ON SCHEMA auth TO %I', app_role);
  EXECUTE format(
    'GRANT SELECT, INSERT, UPDATE, DELETE ON auth.users, auth.sessions, auth.therapist_invites, auth.therapist_child_links TO %I',
    app_role
  );
  EXECUTE format(
    'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA auth TO %I',
    app_role
  );
  EXECUTE format(
    'ALTER DEFAULT PRIVILEGES FOR ROLE auxel_auth IN SCHEMA auth GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I',
    app_role
  );
  EXECUTE format(
    'ALTER DEFAULT PRIVILEGES FOR ROLE auxel_auth IN SCHEMA auth GRANT USAGE, SELECT ON SEQUENCES TO %I',
    app_role
  );

  RAISE NOTICE '039: dual-write grants applied for role %', app_role;
END $$;

-- Advisory-locked backfill + delta (default lock — see ADR 002).
DO $$
BEGIN
  PERFORM pg_advisory_lock(872014039);

  INSERT INTO auth.users (id, email, password_hash, name, role, display_title, organization, created_at)
  SELECT id, email, password_hash, name, role, display_title, organization, created_at
  FROM public.users
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.sessions (id, user_id, token, expires_at, created_at)
  SELECT id, user_id, token, expires_at, created_at
  FROM public.sessions
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.therapist_invites (
    id, token, token_hash, caregiver_id, child_id, invitee_email, therapist_id,
    status, created_at, expires_at, accepted_at, revoked_at, revoked_by
  )
  SELECT
    id, token, token_hash, caregiver_id, child_id, invitee_email, therapist_id,
    status, created_at, expires_at, accepted_at, revoked_at, revoked_by
  FROM public.therapist_invites
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.therapist_child_links (
    id, therapist_id, child_id, caregiver_id, invite_id, status,
    granted_at, revoked_at, revoked_by, expires_at
  )
  SELECT
    id, therapist_id, child_id, caregiver_id, invite_id, status,
    granted_at, revoked_at, revoked_by, expires_at
  FROM public.therapist_child_links
  ON CONFLICT (id) DO NOTHING;

  -- Delta pass: catch rows written during the first INSERT window.
  INSERT INTO auth.users (id, email, password_hash, name, role, display_title, organization, created_at)
  SELECT id, email, password_hash, name, role, display_title, organization, created_at
  FROM public.users
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.sessions (id, user_id, token, expires_at, created_at)
  SELECT id, user_id, token, expires_at, created_at
  FROM public.sessions
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.therapist_invites (
    id, token, token_hash, caregiver_id, child_id, invitee_email, therapist_id,
    status, created_at, expires_at, accepted_at, revoked_at, revoked_by
  )
  SELECT
    id, token, token_hash, caregiver_id, child_id, invitee_email, therapist_id,
    status, created_at, expires_at, accepted_at, revoked_at, revoked_by
  FROM public.therapist_invites
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.therapist_child_links (
    id, therapist_id, child_id, caregiver_id, invite_id, status,
    granted_at, revoked_at, revoked_by, expires_at
  )
  SELECT
    id, therapist_id, child_id, caregiver_id, invite_id, status,
    granted_at, revoked_at, revoked_by, expires_at
  FROM public.therapist_child_links
  ON CONFLICT (id) DO NOTHING;

  PERFORM setval(
    pg_get_serial_sequence('auth.users', 'id'),
    GREATEST(COALESCE((SELECT MAX(id) FROM auth.users), 1), 1),
    true
  );
  PERFORM setval(
    pg_get_serial_sequence('auth.sessions', 'id'),
    GREATEST(COALESCE((SELECT MAX(id) FROM auth.sessions), 1), 1),
    true
  );
  PERFORM setval(
    pg_get_serial_sequence('auth.therapist_invites', 'id'),
    GREATEST(COALESCE((SELECT MAX(id) FROM auth.therapist_invites), 1), 1),
    true
  );
  PERFORM setval(
    pg_get_serial_sequence('auth.therapist_child_links', 'id'),
    GREATEST(COALESCE((SELECT MAX(id) FROM auth.therapist_child_links), 1), 1),
    true
  );

  PERFORM pg_advisory_unlock(872014039);
END $$;
