-- Down migration for 075_pending_object_deletions.sql. Dropping it forgets objects that still have
-- to be deleted; run the sweeper until the table is empty first.

BEGIN;

DROP TABLE IF EXISTS pending_object_deletions;

COMMIT;
