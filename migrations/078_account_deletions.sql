-- 078: tombstone of every deleted account (S3-4; docs/backlog/S3-4-deletion-gaps.md §2.2).
--
-- Account deletion writes one row here in the same transaction as the row deletes. It is the list a
-- restore re-applies (a restore otherwise brings deleted accounts back) and the list the event-stream
-- job uses to drop a deleted child's entries. Integer ids only: no name, email or content. Account
-- deletion never deletes from this table.
--
-- The restore procedure exports this table BEFORE restoring and merges it back after, because a backup
-- taken before a deletion does not contain that deletion's row (deploy/runbooks/account-deletion-restore.md).

BEGIN;

CREATE TABLE IF NOT EXISTS account_deletions (
  account_id INTEGER PRIMARY KEY,
  child_ids INTEGER[] NOT NULL DEFAULT '{}',
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reason TEXT NOT NULL
);

ALTER TABLE account_deletions DROP CONSTRAINT IF EXISTS account_deletions_reason_check;
ALTER TABLE account_deletions
  ADD CONSTRAINT account_deletions_reason_check CHECK (reason IN ('user_request', 'operator'));

CREATE INDEX IF NOT EXISTS idx_account_deletions_deleted_at ON account_deletions(deleted_at);

COMMIT;
