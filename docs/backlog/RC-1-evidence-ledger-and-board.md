# RC-1: V1 evidence ledger and execution board

**Status:** Ticket doc (2026-10-17). Tier B (release tooling and docs; no runtime change).
**Plan:** V1 plan Section R. The evidence ledger is R.5, the execution board R.9, and the evidence ladder R.4. The
non-waivable invariants are in R.8. Criteria come from `docs/v1_intel` §15 and the plan's Section V.

## 1. Problem
- Release claims live in prose: plan sections, ticket evidence sections, PR text. Nothing links a V1 criterion to
  an executed test run, its environment, its commit and its age.
- As of 2026-10-17, every claim is local (L1) at best. Hosted CI has not run on the open branches.
- Remaining work has no single board with owners, estimates, dependencies and required proof.

## 2. Intended behaviour
1. `release/v1-evidence-ledger.json` has one row per V1 criterion. Each row carries:
   - a stable id and its section;
   - the proof required;
   - the required evidence level (L0–L4) and whether it is non-waivable;
   - evidence entries (test, environment, commit, result, date, expiry);
   - reviewer and plan items (no residual-risk field, RC-2).
2. `release/v1-execution-board.json` has one row per remaining task. Each row carries:
   - track, owner and backup;
   - dependencies;
   - a three-point estimate and the external lead time;
   - the acceptance test, required level and evidence artifact;
   - whether it blocks the release, its contingency and its status.
3. `npm run check:evidence-ledger` validates both files. Always:
   - the fields and enums are valid;
   - ids are unique;
   - every board dependency names a board task;
   - no exception on a non-waivable row.

   With `RELEASE_CANDIDATE_SHA` set, it also requires, for every row, an unexpired evidence entry at or above the
   required level, at that commit, with result `pass`.
4. `npm run render:release-control` writes `docs/release/v1-evidence-ledger.md` and
   `docs/release/v1-execution-board.md` from the JSON (never edited by hand).

## 3. Responsibilities

| Unit | Responsibility |
|---|---|
| `release/v1-evidence-ledger.json` | The criteria and their evidence: the source of truth |
| `release/v1-execution-board.json` | The remaining tasks: the source of truth |
| `scripts/release-control.ts` | Validation (default) and rendering (`--render`); pure functions exported for tests |
| `scripts/release-control.test.ts` | The rules in §2.3, including the release-candidate mode |

## 4. Rules for recording evidence
- A row's evidence names an executed run: `file › test name`, environment, commit, result, date. A test file that
  exists but has not been run is not evidence.
- A known failure is recorded as `fail`, not left out. BLOCKED stays `blocked`.
- One test counts for several rows only if it asserts each row's behaviour.

## 5. Evidence (2026-10-17, L1 local)
- **Tests:** `scripts/release-control.test.ts`, 10 tests:
  - ledger rules;
  - non-waivable exceptions refused;
  - release-candidate mode (level, commit, result, expiry, waivable exception);
  - board rules (unknown dependency or criterion, cycle, estimate order);
  - the committed files are valid.

  Red without the module; green after.
- **Mutation:** disabling the non-waivable rule fails one test.
- **Files:** `release/v1-evidence-ledger.json` holds 48 criteria (V.1, V.2, V.3, the invariants and R.7); `release/v1-execution-board.json` holds 58 tasks across T1–T4. `npm run check:evidence-ledger` reports OK.
- **Release-candidate dry run** at `dev` (`79e651c`): 48 gaps. That is accurate; no criterion is release-ready yet.
- **CI:** the new `check-and-test` step validates both files and fails if the rendered views are stale (run locally: OK).
- **Open:**
  - owners, backups and estimates on the board need the owner's review;
  - the ledger moves up the evidence ladder as runs are recorded (hosted runs once 0.0 is done).
