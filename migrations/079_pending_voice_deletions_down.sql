-- Down migration for 079_pending_voice_deletions.sql. Dropping it forgets voice embeddings that still
-- have to be deleted from voice-service; run the sweeper until the table is empty first.

BEGIN;

DROP TABLE IF EXISTS pending_voice_deletions;

COMMIT;
