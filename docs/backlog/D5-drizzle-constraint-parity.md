# D5: declare F-24's restored constraints in the Drizzle schema

Status: implemented (L1), awaiting review; merge after #333. Owner decision D5 (2026-12-21): "yes, within the
follow[-up]". Follows F-24 (`docs/backlog/F-24-restore-migration-constraints.md`, PR #333) and needs it merged first.

## 1. Why

F-24 found that `db:push` builds tables from `shared/schema.ts` **before** the migrations run, so the migrations'
constraints never existed on such databases. Migration 090 restores them. Until Drizzle declares them too:
- a database built by `db:push` alone (tests, local tools) lacks them;
- `db:push --force` on an existing database could drop constraints Drizzle doesn't know about. The documented upgrade
  path never runs push, but nothing stops someone from doing it.

## 2. Intended behaviour

- **The declarations.** `shared/schema.ts` declares every constraint 090 manages (`migrations/090_…sql`), under the
  same name and with the same definition:
  - 26 CHECKs (the two crisis CHECKs in their widened form, which includes `child_safety_signal`);
  - 29 foreign keys;
  - `UNIQUE (therapist_id, child_id)` on `therapist_child_links` (D2).
- **Push matches 090.** A database built by `db:push` then has exactly the definitions 090 would add, so 090 finds each
  one already present and adds nothing.
- **Only the `public` tables change.** The `auth.*` shadow tables reuse the same column builders but aren't touched.
- **Still held:**
  - the three `care_plan_item_id` keys (D1, PR #334);
  - the suppression-rule UNIQUE (D3).
- **Recorded, not changed:** the 11 column-type differences F-24 recorded.
- **No migration.** 090 stays the way existing databases get these constraints. This change only teaches push about
  them.

## 3. What each piece does

| Piece | Responsibility |
|---|---|
| `shared/schema.ts` | Each table's extras declare the CHECKs with `check(name, sql…)`, the keys with `foreignKey({ name, … }).onDelete(…)` and the D2 `unique(name)` |
| `shared/schemaConstraintParity.test.ts` (new) | Reads 090's own list and checks that Drizzle declares each one: the name; for keys, the column, the referenced table and column, and the delete action; for the UNIQUE, its columns |
| `~/HelpAccessible-local-ci/f24/check-d5.sh` (local L1 harness) | On a throwaway Postgres: (1) `db:push` alone succeeds; (2) it creates all 56 under 090's names; (3) each definition equals 090's exactly (`pg_get_constraintdef`) and is validated; (4) push + migrations: 090 adds and widens nothing; (5) the schema equals push + 090 on the F-24 branch, 090's comments aside |

## 4. Governance and risk

- **Existing databases.** If push is run on an existing database with rows that break a constraint, it now fails
  instead of silently leaving the constraint out. That is the intended direction (§14 data integrity). The upgrade
  path is still `migrate.sh`, where 090 adds the constraint `NOT VALID` and reports violating rows. The preflight is
  deferred until there is a cloud database (D4).
- **Tests.** No test data changes. The system suite already runs on push + migrations + 090, so it already runs with
  these constraints.

## 5. Tests (written first)

| Test | Proves |
|---|---|
| `schemaConstraintParity.test.ts`: every 090 row (55) and the D2 UNIQUE has a Drizzle declaration with matching shape | §2. Red before: no declarations exist |
| `check-d5.sh` on Postgres | Push definitions equal 090's exactly; 090 adds nothing after push |
| System suite, unit suite, tsc | Nothing else changes |

**Mutation checks:**
- a missing CHECK;
- a key with the wrong delete action;
- a CHECK with a narrower value list (the parity test passes, `check-d5.sh` must catch it).

## 6. Results (L1, 2026-12-21)

| Check | Result |
|---|---|
| Parity test before the change | 56 of 56 missing |
| After | 57 of 57 pass |
| `check-d5.sh` on Postgres | 5 of 5: push alone succeeds; all 56 present under 090's names; every definition equals 090's exactly and is validated; 090 after a D5 push marks nothing (was 56); the schema equals push + 090 on the F-24 branch, 090's comments aside |
| System suite (push + migrations) | 24 files passed, 1 skipped (105 tests passed, 7 skipped) |
| Unit suite | 487 files passed, 4 skipped (6,282 tests passed). One Talk test (`ChildTablet.talkKeepsEveryWord`) failed once under full-suite load and passed alone on this branch and on #333's, and in a full re-run: a timing flake, not this change |
| Mutations | 3 of 3 killed: a CHECK left out and a key with the wrong delete action (parity test); the crisis CHECK without `child_safety_signal`, same name (`check-d5.sh`) |
| tsc; ESLint (no new errors); gitleaks | Pass |

The declarations were generated from 090's own rows (`~/HelpAccessible-local-ci/f24/d5-codemod.py`), then checked as
above.

## 7. Merging with D1 (#334)

D1 also edits `shared/schema.ts`. The two PRs conflict on one line only, the `drizzle-orm/pg-core` import: both add
`foreignKey`, and D5 also adds `unique`. Whichever merges second keeps both. Checked on a throwaway merge (not pushed):
with that line resolved, tsc is clean, the parity test passes 57 of 57, and on a database built by push plus
migrations 090 and 091, the D1, D2, F-24 and account-deletion system tests pass 24 of 24.
