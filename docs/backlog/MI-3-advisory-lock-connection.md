# MI-3: the apply-idempotency cleanup takes and releases its lock on one connection

_Tier A (record integrity: a maintenance job that can stop silently). Branch
`fix/mi-3-advisory-lock-connection` from `origin/main` @ `a6e4ce5`. Plan: ACTIVE PLAN, Step 1,
item 6. Listed in `docs/backlog/OBS-identity.md` (MI-3)._

## 1. Problem (code reading, 2026-10-10; red system test in §5)

`cleanupExpiredApplyIdempotency` (`server/storage/db/behavior.ts`) makes three separate calls on
the shared `pg` pool (max 20 connections):

1. `SELECT pg_try_advisory_lock(0xbe11, 1)`, a **session**-level lock;
2. `DELETE FROM behavior_apply_idempotency WHERE applied_at < $1`;
3. `SELECT pg_advisory_unlock(0xbe11, 1)`.

Each call checks out whichever pool connection is free, so the unlock can run on a different
connection from the lock. When that happens:
- `pg_advisory_unlock` returns false (Postgres logs a warning);
- the lock stays held by the first connection, which goes back to the pool idle and keeps it for
  as long as the connection lives.

From then on, every hourly run (`server/index.ts`, errors swallowed) that lands on another
connection gets `false` from `pg_try_advisory_lock` and returns 0. **Expired idempotency rows stop
being deleted, with no error, even with a single app instance.** A run that happens to reuse the
holding connection succeeds, because session locks are re-entrant, but then leaks one more lock
level.

## 2. Intended behaviour

- The lock, the delete and the release happen on **one connection, in one transaction**:
  `pg_try_advisory_xact_lock(0xbe11, 1)` inside `database.transaction(...)`. Postgres releases a
  transaction lock at commit or rollback, so there's no unlock call to misroute and nothing can
  leak, including when the delete throws.
- **Unchanged:**
  - if another run holds the lock, this one returns 0 without deleting;
  - otherwise it deletes rows with `applied_at < olderThan` and returns the count;
  - the namespace and key (`0xbe11`, `1`);
  - the schedule;
  - the memory implementation.

## 3. Governance

- No schema, data or API change. The same rows are deleted under the same condition.
- Multi-instance safety improves as a side effect: the lock still serializes concurrent runs
  across instances.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `server/storage/db/behavior.ts` `cleanupExpiredApplyIdempotency` | Take the transaction lock, delete, return the count; all in one transaction |

## 5. Tests (red before the fix)

`test/system/behavior-idempotency-cleanup-lock.system.test.ts` (Postgres):
- **No leaked lock:** run the cleanup while other queries keep the pool busy, so its calls land on
  different connections. Afterwards, `pg_locks` shows no advisory lock on `(0xbe11, 1)`, and a
  later run still deletes expired rows. Repeated several times.
- **Still exclusive:** while another session holds the lock, the cleanup returns 0 and deletes
  nothing.
- **Still deletes only expired rows:** rows newer than `olderThan` stay.

**Mutations to check:**
- the session lock put back (`pg_try_advisory_lock` with no unlock);
- the lock check ignored.

## 6. Evidence (2026-10-10)

**Status:** Confirmed defect, fixed.

**Test design note:** a first version that only kept the pool busy passed on the old code.
pg-pool hands out the most recently released connection first, so sequential statements usually
reuse one connection. The final test reproduces the real race deterministically: right after the
lock statement returns its connection, a concurrent request checks that connection out, so the
delete and the unlock run elsewhere. The test then releases any locks on that connection, so a
leaked lock never reaches the shared pool.

**Red before the fix:** `expected 1 to be +0`. One advisory lock on `(0xbe11, 1)` was still held
after the cleanup returned, and the "every later run" case failed too.

**Green after:** no lock held, expired rows deleted every round, fresh rows kept, and the run is
still exclusive while another session holds the lock (3/3).

**Mutation checks** (isolated worktree, clean tree before and after at `2e143d9`; restored with
`git checkout --`; 0 advisory locks left in the database afterwards):

| # | Mutation | Killed by |
|---|---|---|
| L1 | Session lock (`pg_try_advisory_lock`) back inside the transaction, with no unlock | 2 tests |
| L2 | Lock result ignored | exclusivity test |

**Runs:**
- `tsc`: clean.
- `npm run test:system` on a throwaway database: 41 passed, 1 skipped (Redis-only).
- Local CI mirror (`ci.yml`): 23/23 at `2e143d9` (4527 unit tests with Postgres).
- Extra jobs: 10/10, including migration-validate, the backup/restore and deploy-rollback drills,
  gitleaks, and Semgrep (78 rules on 2 changed files, 0 findings).
