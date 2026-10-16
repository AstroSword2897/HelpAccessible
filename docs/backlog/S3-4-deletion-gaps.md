# S3-4: Close the account-deletion gaps

**Status:** Implemented on `fix/s3-4-deletion-gaps` (2026-10-15); awaiting review. Tier A (child data).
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

aac-service has no database connection; the `aac` rows are written by the main app itself (053 backfill,
dual-write in the same transaction). Owner decision 2026-10-15: the main app deletes them.

- Migration 077 grants the app role `SELECT, DELETE` on `aac.tablet_events` and `aac.child_board_settings`
  (it already had `INSERT`/`UPDATE`; a `DELETE ... WHERE` also needs `SELECT`).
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
| `migrations/077`-`079` (+ `_down`) | `aac` grant (077), `account_deletions` (078), `pending_voice_deletions` (079) |
| `server/accountDeletion/childDataTables.ts` | Classify `aac` child tables and the two new tables |
| `server/storage/db/accountDeletion.ts` | `aac` deletes, tombstone and pending voice rows inside the transaction |
| `server/accountDeletion/deleteAccount.ts` | Collect voice items before; delete them after commit |
| `server/accountDeletion/pendingVoiceDeletions.ts` | Delete now, record failures, hourly sweep |
| `server/voiceTtsProxy.ts` | Client for `POST /embeddings/delete` (aborted at 10 s) |
| `server/security/voiceServicePolicy.ts` | Production refuses a voice service without its token |
| `server/accountDeletion/restoreReapply.ts` | Export / re-apply logic behind the two scripts |
| `server/observability/deletionMetrics.ts` | Deletion metrics |
| `voice-service/main.py` | The delete endpoint |
| `shared/events/publish.ts` | `MAXLEN ~` on write |
| `server/events/streamRetention.ts` | Daily trim and deleted-account cleanup |
| `scripts/account-deletions-{export,reapply}.ts`, runbook | Restore hook |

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

## 7. Found while implementing

- **`voice_enrollments` was never classified** (migration 074). The drift guard failed on `main`; rows were
  removed by FK cascade. Fixed. The family system test's setup also threw on it, so six tests were
  reported as skipped instead of failing.
- **Approximate `XTRIM MINID ~` does not enforce 30 days.** On a real Redis a 40-day-old entry survived,
  because approximate trimming only drops whole stream nodes. The job trims exactly.
- **A restore rolls id sequences back**, so a new account could take a deleted one's id and a re-apply keyed
  on the id would delete it. The re-apply moves the sequences past every tombstoned id and never deletes an
  account created after its tombstone. A real deletion replaces a tombstone older than the account.
- **The mail webhook failed open:** with `MAILGUN_TEST_INBOX_RECIPIENT` unset, every stored inbound message
  was kept in `email_inbox_messages`, which deletion treats as non-account data. It now fails closed.
- **The drift guard could pass vacuously:** `information_schema` shows a role only the tables it may access
  (0 of 78 for a role with no privileges). It reads `pg_catalog` now and requires all scanned schemas.
- **The embedding delete was not cancelled at its deadline** (the 10 s race only stopped waiting). It carries
  an abort signal now.

## 8. Audit of the deletion classification (2026-10-15)

| Item | Finding | Status |
|---|---|---|
| `therapist_access_log` | When a therapist deletes their account, rows recording their reads of other families' children keep `therapist_id` (no FK). Columns: id, therapist_id, child_id, route, method, occurred_at, request_id | **Open, owner/legal decision:** keep as audit history, null the id (pseudonymize), or delete |
| `outbox_events` by `payload->>'childId'` | All four event types require a top-level integer `childId` (`envelopeBase`), and no payload nests another child's id. Not enforced at insert: the relay validates only at publish | Confirmed safe for current types; optional hardening: a `CHECK (payload ? 'childId')` |
| `pending_voice_deletions` | Holds `kind`, a 64-hex content hash, timestamps, attempts, last error (max 500 chars of an HTTP error, no content). Rows go when voice-service confirms; a row that never succeeds is retried hourly forever, visible through `deletion.oldest_pending{store="voice_embeddings"}`. Same database role as the app | Confirmed as designed; alert threshold is an open decision (plan 6A.7) |
| `email_inbox_messages` | Was fed every stored inbound mail when the recipient was unset (fixed above). Still not deleted by account deletion: mail sent to the test inbox by a real person stays | Fixed (fail-open); what may land in the inbox remains a Legal-review question |
| `AAC_VIA_SERVICE` gate | Read at call time; `deleteAccount` is the only path to the row deletion (the restore re-apply uses it too), so it cannot be bypassed. Residual: after the flag is turned off, aac-service's in-memory store keeps earlier taps until that process restarts, and aac-service has no delete | Open, low: restart aac-service when turning the flag off, or add a delete to aac-service before the flag is ever used in production |
| Drift guard / `OPTIONAL_TABLES` | Rejects duplicates across all three lists, unclassified tables and listed-but-missing tables; now privilege-independent and fails if a scanned schema is missing. Only `schema_migrations` is optional | Confirmed |

## 9. Evidence (2026-10-15, local)

- Postgres system tests on a fresh push + all-migrations database: 78 passed, 1 skipped (17 files).
- Unit suite: 4969 passed; 3 failed in two client Talk tests that fail identically on `origin/dev`
  (they read the old shared queue key; fix `adcc86a` is on the unmerged `feat/v1-tablet-reliability`).
- voice-service: 27 tests passed (Python 3.11, CPU torch, as in CI).
- Real Redis: `streamRetention.redis.test.ts` passed against local Redis.
- Migration 077 checked as a non-superuser app role: no `DELETE` before, `DELETE` via the partitioned parent
  after, none on `aac.boards`.
- Mutation checks in clean worktrees, each caught: skipping `aac` deletes; dropping the tombstone guard and
  the insert; dropping the voice call in deletion and in voice removal; dropping the stream `XDEL`;
  dropping the sequence advance and the created-after guard.
- Not done: hosted CI (no `gh` login), staging, a restore drill against a real backup (gate REL-5).
