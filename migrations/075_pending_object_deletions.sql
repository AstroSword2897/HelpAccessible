-- S3-3 (review of PR #228): stored objects still to delete after an account deletion.
--
-- Account deletion removes the rows and records here, in the same transaction, every stored object
-- the account owned (voice samples, mail blobs). The objects are deleted after the commit; a record
-- is removed once its object is gone, and a sweeper retries the rest. The key is the only content:
-- no user or child column, so nothing here identifies the deleted account beyond the key itself.
--
-- 075: 073 is PR #214 (playtime world progression) and 074 is VERIFY-2 (voice enrollments).

BEGIN;

CREATE TABLE IF NOT EXISTS pending_object_deletions (
  id SERIAL PRIMARY KEY,
  object_key TEXT NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_attempt_at TIMESTAMPTZ
);

-- One record per object: a repeated deletion doesn't queue the same key twice.
CREATE UNIQUE INDEX IF NOT EXISTS pending_object_deletions_key_unique
  ON pending_object_deletions(object_key);

CREATE INDEX IF NOT EXISTS idx_pending_object_deletions_requested
  ON pending_object_deletions(requested_at);

COMMIT;
