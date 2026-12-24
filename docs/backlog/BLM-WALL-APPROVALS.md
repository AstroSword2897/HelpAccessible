# BLM wall approvals: close out the C-2 and M4–M6 entries without an approvedBy

## Why
`release/blm-wall-exceptions.json` on `main` has two entries with an empty `approvedBy`:

| # | Entry | Rule-set version | Paths |
|---|---|---|---|
| 0 | C-2 (`docs/backlog/C-2-blm-decisions.md`) | `blm-ruleset-2` | 8 paths: `engine/fixtures/clinical/index.ts`, `outcomeCalibration(.test).ts`, `pipeline(.test).ts`, `scorePatterns(.test).ts`, `interventionRules.ts` |
| 2 | BLM measurement fixes M4–M6 (`docs/behavior/BLM_MEASUREMENT_FIXES.md`) | `blm-ruleset-4` | `engine/matchers/lowRecoveryRate.ts`, `engine/measurementFixes.test.ts` |

`scripts/blm-wall-exceptions.mjs` counts an entry only when `approvedBy` is filled in **and** its rule-set version is
the current one, which is `blm-ruleset-9`. So neither entry allows anything today: this is not an open bypass. The gap
is in the record. Walled changes are on `main`, and for C-2 the file holds no approval.

## Findings (2026-12-19)
**C-2.**
- Added on 2026-10-17 (`8a5016ee`), "awaiting the owner's approvedBy". It was never filled in.
- PR #250 (`feat/blm-governance`, merged 2026-10-21) brought exactly these 8 walled paths onto `main`.
- The owner's decisions behind the change are recorded in `docs/backlog/C-2-blm-decisions.md` §1 (owner,
  2026-10-16). The wall exception record was not completed.
- Hosted CI on #250 shows `behavior-gates` failing in about 2 seconds, the billing failure, so the guard never
  actually ran on that PR.

**M4–M6.**
- Added on 2026-11-05 (`8d51183d`), when the fixes were developed on the stacked branches (#274–#276).
- The same two paths landed on `main` later under the entry "Land BLM stack M4-M13 on main" (`blm-ruleset-6`,
  `approvedBy: AstroSword2897`), which covers both paths.
- The M4–M6 entry is the leftover record from the stacked branches.

## Intended outcome
For each entry, the owner decides one of the following:

| Entry | Option A | Option B |
|---|---|---|
| C-2 | The owner fills `approvedBy`, which records approval of the C-2 change that is already on `main` (decisions of 2026-10-16) | The owner marks it as not approved, and the C-2 changes get a separate review |
| M4–M6 | The owner fills `approvedBy` for completeness | The entry is marked superseded by "Land BLM stack M4-M13 on main". It is kept as history and not deleted |

## Rules
- `approvedBy` is filled in only by the owner, or on the owner's explicit instruction for that entry. It is never
  filled in just to make a guard pass.
- No entry is deleted. A superseded entry stays in the file as history.
- No rule-set bump. These entries are for past versions, and nothing in the rules changes.
- This is separate from #308 and from any feature PR.

## Checks
After the owner's decision:
- `node scripts/blm-wall-exceptions.mjs` prints the same allowed paths as before. Old-version entries never count,
  so nothing new is allowed.
- `vitest run scripts/blm-wall-exceptions.test.ts` passes.
- `bash scripts/ci-playtime-blm-untouched.sh` and `bash scripts/ci-assessment-blm-untouched.sh` pass on `main`.
- If a "superseded" marker is added, `blm-wall-exceptions.mjs` must accept it. That needs a test that an entry
  marked superseded is never counted.
