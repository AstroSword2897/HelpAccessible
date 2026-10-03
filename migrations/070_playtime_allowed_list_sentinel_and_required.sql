-- AU-PLAY-02 (Epic 1b): allowed-list sentinel and required-activity tracking.
--
-- Contract for playtime_settings.allowed_world_ids / allowed_domain_ids:
--   NULL = all allowed, '[]' = nothing allowed, non-empty array = only those.
-- Before this migration '[]' was read as "all allowed", so existing '[]' values become NULL to
-- keep their meaning; every conversion is recorded in playtime_settings_070_audit.
-- Idempotent: after the first run no '[]' rows remain to convert, and the DDL is guarded.
-- Table names are unqualified on purpose (runs under the active search_path).

ALTER TABLE playtime_settings ALTER COLUMN allowed_world_ids DROP NOT NULL;
ALTER TABLE playtime_settings ALTER COLUMN allowed_domain_ids DROP NOT NULL;

CREATE TABLE IF NOT EXISTS playtime_settings_070_audit (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL,
  column_name TEXT NOT NULL CHECK (column_name IN ('allowed_world_ids', 'allowed_domain_ids')),
  old_value JSONB NOT NULL,
  converted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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

-- Required activities: snapshotted at session start, completed by accepted trials.
ALTER TABLE playtime_sessions
  ADD COLUMN IF NOT EXISTS required_subdomain_ids JSONB NOT NULL DEFAULT '[]';
ALTER TABLE playtime_sessions
  ADD COLUMN IF NOT EXISTS completed_required_subdomain_ids JSONB NOT NULL DEFAULT '[]';
