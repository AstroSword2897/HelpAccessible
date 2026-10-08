# AUX-57: Migrate voice data ownership into `voice` schema

Jira: Task · High · In Progress · labels: database, migration, phase-1, voice.
Repository baseline: `main` @ `9167fcc`.

## Acceptance criteria vs. the repository

| Criterion | Evidence | Status | Action |
|---|---|---|---|
| (description) Migrate enrollment metadata into the `voice` schema | It's JSON inside `child_profiles.communication_board`, not a table | Blocked (DR-01) | — |
| (description) Migrate `voice_usage_events`, `voice_system_events`, `pronunciation_overrides` | All three in `public`; the `voice` schema is empty (`035`) | Unsatisfied; blocked on a G5 ADR | This PR removes the code obstacle (below) |
| (description) Migrate object-store keys `voice-samples/{childId}.*` | Keys live in S3 or on disk, not in Postgres | Contradicted as worded | DR-01 |
| (description) Dual-write for 1–2 weeks before cutover | No dual-write; no environment to run one | Unsatisfied and unverifiable | After the ADR |
| (AC) "Reconciliation job reports zero diffs between old and new stores for 3+ consecutive days" | No voice reconciler | Unsatisfied and unverifiable | After the ADR; needs an environment |

## What this PR does (F-1; no schema or behaviour change in production)

- **Pronunciation goes through `IStorage`.**
  - `server/pronunciation/store.ts` used to query Postgres directly through `db`, with its own
    module-level in-memory list when there was no database.
  - It now keeps only validation and defaults, and calls four new `IStorage` methods:
    - `ensurePronunciationSeeds`;
    - `listPronunciationOverrides`;
    - `upsertPronunciationOverride`;
    - `deletePronunciationOverride`.
  - Implementations: `server/storage/db/pronunciation.ts` (the previous queries, unchanged) and
    `server/storage/memory/pronunciation.ts`.
  - A dual-write (F-2b) can now wrap one place, as `aacDualWrite.ts` does for AAC. That was blocker 3
    in the AUX-57 specification.
  - The exported functions keep their signatures, so the 9 modules that import them are unchanged.
- **One behaviour change, in tests only.**
  - With `NODE_ENV=test` and `DATABASE_URL` set, as in CI's `check-and-test`, `createStorage()`
    returns `MemoryStorage`, but the old store wrote to Postgres anyway.
  - Pronunciation now follows the test storage like every other table.
  - In production and local runs the same store is chosen as before: Postgres when `DATABASE_URL`
    is set, memory otherwise.
- **Parity tests** in `server/storageParity.test.ts` (run against Postgres in CI):
  - **Pronunciation:**
    - seeds are global;
    - a repeated (child, term) updates the same row;
    - another child neither sees nor deletes the row;
    - delete is scoped to the child and reports false the second time.
  - **Voice usage and system events:** default fields, newest-first order and the usage summary.
    The last-event timestamp is excluded, because it's wall-clock time.
  - **Mutation evidence:** each of these, in the memory store, fails the pronunciation parity test:
    - a delete that ignores the child;
    - an upsert that never updates;
    - a list that shows other children's rows.
  - **Run:** the full suite passes with `DATABASE_URL` set (4,390 tests, none skipped).

## Decisions for owners (TO CONFIRM)

- **DR-01 (voice / data):** do enrollment metadata and object keys move, and how?
  - **Enrollment metadata:** extract it into a `voice` table, or leave it in `child_profiles`.
  - **Object keys:** keep them in the object store and index them in a table.
- **G5 ADR (architecture):**
  - a voice extraction ADR is required before any `SET SCHEMA` (`docs/GOVERNANCE.md` G5);
  - `scripts/ci-privilege-guard.sh` refuses the migration without one;
  - `pronunciation_overrides` has a foreign key to `child_profiles`, which `SERVICE_BOUNDARIES.md:25`
    forbids across schemas, so the ADR must decide where it lives.

## Definition of done for the ticket

- This PR merged with `storageParity` green in CI.
- The ADR and DR-01 decided. Then: migration, dual-write (`voiceDualWrite.ts`), backfill, a row-level
  reconciler, and 3 consecutive zero-diff reports from a running environment.
