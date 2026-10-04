-- AU-PLAY-02 (Epic 1b): allowed-list sentinel and required-activity tracking.
--
-- Contract for playtime_settings.allowed_world_ids / allowed_domain_ids:
--   NULL = all allowed, '[]' = nothing allowed, non-empty array = only those.
-- Before this migration '[]' was read as "all allowed", so existing '[]' values become NULL to
-- keep their meaning; every conversion is recorded in playtime_settings_070_audit.
--
-- The conversion runs exactly once, guarded by a row in data_migration_markers. After 070, '[]'
-- is a caregiver's deliberate "nothing allowed", and every runner re-applies all migrations, so a
-- second conversion would silently turn that restriction into "all allowed".
-- Both tables are also declared in shared/schema.ts, so `drizzle-kit push` keeps them.
-- Table names are unqualified on purpose (runs under the active search_path).

ALTER TABLE playtime_settings ALTER COLUMN allowed_world_ids DROP NOT NULL;
ALTER TABLE playtime_settings ALTER COLUMN allowed_domain_ids DROP NOT NULL;

CREATE TABLE IF NOT EXISTS data_migration_markers (
  name TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS playtime_settings_070_audit (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL,
  column_name TEXT NOT NULL,
  old_value JSONB NOT NULL,
  converted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM data_migration_markers WHERE name = '070_playtime_allowed_list_sentinel') THEN
    INSERT INTO playtime_settings_070_audit (child_id, column_name, old_value)
    SELECT child_id, 'allowed_world_ids', allowed_world_ids
    FROM playtime_settings
    WHERE allowed_world_ids = '[]'::jsonb;

    INSERT INTO playtime_settings_070_audit (child_id, column_name, old_value)
    SELECT child_id, 'allowed_domain_ids', allowed_domain_ids
    FROM playtime_settings
    WHERE allowed_domain_ids = '[]'::jsonb;

    UPDATE playtime_settings SET allowed_world_ids = NULL WHERE allowed_world_ids = '[]'::jsonb;
    UPDATE playtime_settings SET allowed_domain_ids = NULL WHERE allowed_domain_ids = '[]'::jsonb;

    INSERT INTO data_migration_markers (name) VALUES ('070_playtime_allowed_list_sentinel');
  END IF;
END $$;

-- Required activities: snapshotted at session start, completed by accepted trials.
ALTER TABLE playtime_sessions
  ADD COLUMN IF NOT EXISTS required_subdomain_ids JSONB NOT NULL DEFAULT '[]';
ALTER TABLE playtime_sessions
  ADD COLUMN IF NOT EXISTS completed_required_subdomain_ids JSONB NOT NULL DEFAULT '[]';
