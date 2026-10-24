-- 079: voice embeddings still to delete from voice-service (S3-4; docs/backlog/S3-4-deletion-gaps.md §2.3).
--
-- Account deletion records here, in the same transaction as the row deletes, each child's enrollment id
-- and the SHA-256 of its stored voice sample (voice-service keys its cached latents by both). After the
-- commit the app asks voice-service to delete them; a row is removed once voice-service confirms, and an
-- hourly sweeper retries the rest. Removing a child's voice records the same two items. No user or child
-- column: the item ids are content hashes.

BEGIN;

CREATE TABLE IF NOT EXISTS pending_voice_deletions (
  kind TEXT NOT NULL,
  item_id TEXT NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_attempt_at TIMESTAMPTZ,
  PRIMARY KEY (kind, item_id)
);

ALTER TABLE pending_voice_deletions DROP CONSTRAINT IF EXISTS pending_voice_deletions_kind_check;
ALTER TABLE pending_voice_deletions
  ADD CONSTRAINT pending_voice_deletions_kind_check CHECK (kind IN ('enrollment', 'reference'));

ALTER TABLE pending_voice_deletions DROP CONSTRAINT IF EXISTS pending_voice_deletions_item_id_format;
ALTER TABLE pending_voice_deletions
  ADD CONSTRAINT pending_voice_deletions_item_id_format CHECK (item_id ~ '^[0-9a-f]{64}$');

CREATE INDEX IF NOT EXISTS idx_pending_voice_deletions_requested ON pending_voice_deletions(requested_at);

COMMIT;
