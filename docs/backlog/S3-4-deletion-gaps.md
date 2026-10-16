# S3-4: Close the account-deletion gaps

**Status:** In progress (2026-10-15). Tier A (child data).
**Decisions:** owner, 2026-10-15 (`docs/V1_DATA_GOVERNANCE.md` §2, §2.1, §4 on `docs/block-a-v1-governance`).
**Follows:** S3-3 (`docs/backlog/S3-3-account-deletion.md`).

## 1. Problem (code reading, 2026-10-15)

In-app account deletion (S3-3) removes the account's Postgres rows in `public` and `assessment` and its
stored objects. Four places keep the account's data afterwards:

1. **`aac.tablet_events` and `aac.child_board_settings`.** Migration 053 copied every Talk tap into
   `aac.tablet_events`, and `AAC_SCHEMA_DUAL_WRITE` keeps copying (`server/storage/db/behavior.ts:335`).
   The app role can `INSERT`/`UPDATE` there but not `DELETE`, and `childDataTables.ts` lists `aac` as
   unreachable. Deleted accounts keep their tap text.
2. **Voice embeddings.** voice-service writes enrollment latents to
   `cache/embeddings/enrollments/<id>.pt` and reference latents (keyed by the SHA-256 of the sample sent
   with `/synthesize`) to `cache/embeddings/<hash>.pt` (`voice-service/main.py:286-417`). It has no
   delete endpoint. The same gap applies when a caregiver removes a child's voice
   (`DELETE /api/communication/voice-sample`).
3. **Redis event stream.** `shared/events/publish.ts` uses a plain `XADD`: no cap, no trim. Entries
   carry `childId` and `speakText`, and stay forever.
4. **Restore.** Restoring a backup taken before a deletion brings the account back. Nothing records
   which accounts were deleted.

Also found: the hourly object sweeper's timer is not added to `recurringJobs` (`server/index.ts:302`),
so graceful shutdown does not stop it.

## 2. Intended behaviour

### 2.1 `aac` rows (decided: main app, same transaction)

- A migration grants the app role `DELETE` on `aac.tablet_events` and `aac.child_board_settings` (it
  already has `INSERT`/`UPDATE` there under ADR-008).
- `deleteAccountData` deletes both tables' rows for the account's children in the existing transaction.
  If the `aac` schema is absent (a database that never ran 052), the step is skipped: there is nothing
  to delete.
- The drift test covers `aac` as well, so a new child-keyed `aac` table fails it until classified.
- The dual-write path is unchanged.

### 2.2 Tombstone

- `account_deletions (account_id PK, child_ids int[], deleted_at, reason)` is written in the same
  transaction. `reason` is `user_request` or `operator`. It holds integer ids only, and account deletion
  never deletes it (classified as non-account data).
- Deleting an already-deleted account updates nothing and does not fail.

### 2.3 Voice embeddings

- voice-service: `POST /embeddings/delete` (service token) with `{enrollment_ids: [], reference_hashes: []}`.
  Every id must be 64 lowercase hex, at most 50 of each. It removes the matching `.pt` files and returns
  `{deleted, missing}`. A missing file is success (idempotent).
- Account deletion collects each child's enrollment id and the SHA-256 of its stored voice sample
  **before** the transaction. Inside it, they go into `pending_voice_deletions (kind, item_id)`. After
  commit the app calls voice-service, and clears the rows that succeeded. Failures stay for an hourly
  sweeper, like objects.
- Removing a child's voice records and deletes the same two items.
- With no voice service configured, nothing is recorded: there is no cache to delete from.

### 2.4 Redis stream (decided: 30 days)

- `publishEvent` writes with `XADD ... MAXLEN ~ <cap>` (`EVENTS_STREAM_MAXLEN`, default 1,000,000).
- A daily job:
  - trims entries older than 30 days (`XTRIM MINID ~ <now-30d>`);
  - scans what is left and `XDEL`s entries whose `childId` belongs to an account in `account_deletions`.
    Deleted-account entries therefore last at most one day.
- The job runs only where Redis is configured, and only one instance runs it at a time (Postgres
  advisory lock).

### 2.5 Restore hook

- `scripts/account-deletions-export.ts` writes `account_deletions` to a file before a restore.
- `scripts/account-deletions-reapply.ts`, after the restore:
  - merges that file back in;
  - re-runs full account deletion for every listed account that still has a `users` row;
  - deletes any leftover rows keyed to the listed `child_ids`.
  It is idempotent.
- The runbook makes both steps part of every restore, and the restore drill proves it (gate REL-5).

### 2.6 Observability (plan 6A, folded in)

- `deletion.jobs{state}`, `deletion.duration` (s), `deletion.store_ack{store,outcome}`, and
  `deletion.oldest_pending` (s, gauge over both pending tables).
- None of these carries an id.

## 3. Governance

- Tier A: doc first, red test, mutation check in a clean worktree, one file per commit.
- No change to BLM files. No change to the `aac` dual-write path.
- New tables are classified in `childDataTables.ts`, and the drift test enforces it.
- Deletion still always completes for the caregiver. Work outside Postgres is recorded durably and
  retried, never silently dropped.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `migrations/077_deletion_gaps.sql` (+ `_down`) | `account_deletions`, `pending_voice_deletions`, `DELETE` grant on the two `aac` tables |
| `server/accountDeletion/childDataTables.ts` | Classify `aac` child tables and the two new tables |
| `server/storage/db/accountDeletion.ts` | `aac` deletes, tombstone and pending voice rows inside the transaction |
| `server/accountDeletion/deleteAccount.ts` | Collect voice items before; delete them after commit |
| `server/accountDeletion/pendingVoiceDeletions.ts` | Delete now, record failures, hourly sweep |
| `server/voiceTtsProxy.ts` | Client for `POST /embeddings/delete` |
| `voice-service/main.py` | The delete endpoint |
| `shared/events/publish.ts` | `MAXLEN ~` on write |
| `server/events/streamRetention.ts` | Daily trim and deleted-account cleanup |
| `scripts/account-deletions-{export,reapply}.ts`, runbook | Restore hook |
| `server/observability/metrics.ts` | Deletion metrics |

## 5. Tests (red first)

1. System: after deletion, no `aac.tablet_events` or `aac.child_board_settings` row for family A;
   family B intact. The drift test lists `aac` tables.
2. System: deletion writes one `account_deletions` row with the child ids. A repeat is a no-op.
3. pytest: the delete endpoint removes enrollment and reference files, treats missing ones as success,
   rejects bad ids (422) and a missing token (401), and refuses path tricks.
4. Unit: deletion calls voice-service with the enrollment id and the sample hash. A failure leaves
   pending rows, and the sweeper clears them once voice-service answers.
5. Unit: removing a child's voice deletes its embeddings too.
6. Unit + Redis: `publishEvent` caps the stream. The daily job removes old entries and deleted children's
   entries, and keeps the rest.
7. System: export, restore an older dump, reapply. The deleted account and its rows are gone again.
8. Unit: deletion metrics emit with bounded labels only.

## 6. Open

- The `MAXLEN ~` cap (default 1,000,000), to be sized from a staging measurement.
- Whether stream entries should carry `speakText` at all (separate decision).
