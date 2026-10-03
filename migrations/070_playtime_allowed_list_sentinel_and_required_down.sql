-- Rollback 070. Pre-070 code reads '[]' as "all allowed", so NULL ("all allowed") maps back to
-- '[]'. Lossy by design: an intentional post-070 '[]' ("nothing allowed") also becomes '[]',
-- which old code reads as "all allowed". Rolling back therefore relaxes caregiver restrictions
-- that were set to "nothing"; list them first with:
--   SELECT child_id FROM playtime_settings
--   WHERE allowed_world_ids = '[]'::jsonb OR allowed_domain_ids = '[]'::jsonb;

UPDATE playtime_settings SET allowed_world_ids = '[]'::jsonb WHERE allowed_world_ids IS NULL;
UPDATE playtime_settings SET allowed_domain_ids = '[]'::jsonb WHERE allowed_domain_ids IS NULL;
ALTER TABLE playtime_settings ALTER COLUMN allowed_world_ids SET NOT NULL;
ALTER TABLE playtime_settings ALTER COLUMN allowed_domain_ids SET NOT NULL;

ALTER TABLE playtime_sessions DROP COLUMN IF EXISTS completed_required_subdomain_ids;
ALTER TABLE playtime_sessions DROP COLUMN IF EXISTS required_subdomain_ids;

-- Clear the one-shot marker so a later re-apply of 070 converts '[]' again (it means "all" again).
DELETE FROM data_migration_markers WHERE name = '070_playtime_allowed_list_sentinel';

-- The audit table is kept (it is the record of what 070 converted). Drop it manually if needed.
