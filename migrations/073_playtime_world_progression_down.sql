-- Down migration for 073_playtime_world_progression.sql.
--
-- Dropping playtime_world_progress and playtime_world_customization destroys children's
-- collections and cosmetic choices. The reset audit is dropped last and deliberately listed
-- here rather than preserved: it only describes rows in the two tables above, so keeping it
-- after they are gone would leave an audit trail pointing at nothing.

BEGIN;

ALTER TABLE playtime_settings DROP COLUMN IF EXISTS allowed_customization_ids;
ALTER TABLE playtime_settings DROP COLUMN IF EXISTS customization_enabled;

DROP TABLE IF EXISTS playtime_world_reset_audit;
DROP TABLE IF EXISTS playtime_world_customization;
DROP TABLE IF EXISTS playtime_world_progress;

COMMIT;
