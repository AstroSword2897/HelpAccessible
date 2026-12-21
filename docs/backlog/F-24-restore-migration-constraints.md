# F-24: restore the constraints the migrations define but push-built databases lack

**Status:** proposed (PR open, not approved). Five constraints are held for owner decisions (§5).
**Found in:** SP-4a audit (`docs/audit/V1_STATUS_AND_PLAN_REPORT_2026-12-20.md`, row F-24), which named two tables.
This investigation found the problem is general.

## 1. What is wrong

A new database is built by `npm run db:push` (Drizzle), then `npm run db:migrate`. This is the documented path:
`migrations/README.md`, and the release job refuses an empty database with "bootstrap first". CI and the system
tests build theirs the same way.

Many migrations create their table with `CREATE TABLE IF NOT EXISTS … (…, CONSTRAINT …)`. Push has already made
that table from `shared/schema.ts`, which declares none of those constraints, so the migration's `CREATE` does
nothing. **Every database built the documented way is missing constraints the migrations define.**

### Measured (2026-12-21, throwaway Postgres 17)

Two databases were built from `origin/main`:
- **A:** push, then every migration (the documented path);
- **C:** push, then every table that a migration creates was dropped, then every migration, so those tables come
  from the migration SQL.

The constraints of the 104 migration-created tables were then compared by definition (`pg_get_constraintdef`).

| | Count |
|---|---|
| Constraints defined by migrations, missing on A | **63**, across 28 tables (32 foreign keys, 26 CHECKs, 5 UNIQUE) |
| Constraints on A that C lacks | 0 |
| Column type differences (A vs C) | 11 (for example `int4`/`int8` ids, `timestamp`/`timestamptz`, `jsonb`/`text[]`) |

The column types mean a database built from migrations alone cannot run the app. The closed-loop system test
fails on C with "malformed array literal" on `outcome_snapshots.pattern_ids`. Push-then-migrate is the only real
build path, and Drizzle is authoritative for column types. Type drift is recorded here and **not** changed by F-24.

## 2. Restoring the migrations' text exactly would break the app

The constraints were checked one by one against what the app writes today:

| Finding | Evidence | Consequence |
|---|---|---|
| **A child's safety alert would be refused.** `crisis_events.trigger_type` CHECK (018) allows `pattern_threshold`, `caregiver_sos`, `recommendation_neglect`. The app also writes `child_safety_signal` (`server/registerPhase4Routes.ts:653`). Likewise `crisis_signal_snapshots.source` lacks `child_safety_signal` (`server/crisisEngine.ts:13-18`) | Insert on C: `violates check constraint "crisis_events_trigger_type_check"`. On A: accepted | Restored as written, the CHECK would block child-raised safety alerts. Restored here with the app's current value sets (`shared/schema.ts:1577-1583`, `CrisisEvaluationSource`) |
| **Account deletion would fail** for any family with a crisis suppression rule. `crisis_suppression_rules.created_by_event → crisis_events` has no `ON DELETE` action. Deletion removes `crisis_events` before `crisis_suppression_rules` (alphabetical `CHILD_ID_TABLES`). The app sets `created_by_event` (`server/registerPhase4Routes.ts:964`) | `account-deletion.system.test.ts` on C: `violates foreign key constraint "crisis_suppression_rules_created_by_event_fkey"` | Fixed in `server/storage/db/accountDeletion.ts`: suppression rules are deleted before the events. Same rows deleted, in a different order |
| **Plan replace would change what the Overview shows.** The three `care_plan_item_id` keys (`caregiver_outcome_reports` 087, `intervention_completions`, `therapist_reviews` 088) are `ON DELETE SET NULL`. Replacing a plan deletes its items (`server/storage/db/behavior.ts:95`). The Overview shows a plan item's newest report that names the item, **or names no item for the same idea** (`client/src/lib/caregiverGuidance.ts:56-66`) | Code reading | With the keys, a report about an old item becomes item-less, so it appears on the new plan's item for that idea. Today it never does. **Held: owner decision D1** |
| `public.therapist_child_links UNIQUE (therapist_id, child_id)`: the app inserts a link on every accepted invite with no existing-link check (`server/phase4StorageCore.ts:130, 177`) | Code reading; the `auth` shadow already has this UNIQUE | Re-linking a therapist after a revoke may already conflict in the shadow, and would conflict in `public`. **Held: D2**, needs a test of re-link after revoke |
| `crisis_suppression_rules UNIQUE (child_id, trigger_type)`: the upsert is select-then-insert with no lock (`server/phase4StorageCore.ts:545-575`) | Code reading | Concurrent requests may already have made duplicates. With the UNIQUE, the second request errors. **Held: D3** |
| 3 UNIQUE constraints (`behavior_apply_idempotency`, `data_retention_policies`, `outbox_events`) | Equivalent unique indexes exist on A | Already enforced. Nothing to restore |

Everything else was checked against the app's value types and writes, and matches:
- the remaining 24 CHECKs: output modes, statuses, theme ids, pronunciation categories and sources, support
  contexts, `recorded_by`, `selected_by`, `initiated_by`, alert channel, synthetic ids and statuses, completion
  source, and the RAG claim arrays and non-empty text (`server/rag/ingest.ts:38`);
- the 29 other foreign keys. Only the child's caregiver can acknowledge, escalate or resolve a crisis
  (`server/registerPhase4Routes.ts:956-960`), so the `*_by → users` keys always name an account whose rows go
  first.

## 3. What migration 090 does

`migrations/090_restore_migration_constraints.sql` restores **55** constraints: 24 CHECKs as written, 2 CHECKs
widened to the app's current values, and 29 foreign keys. It is written so it can't break existing data:

1. **Skip what is there.** A constraint whose definition already exists on the table is skipped, whatever its
   name.
2. **`NOT VALID` first.** Each constraint is added `NOT VALID`. That enforces it for new writes at once but does not
   check or change existing rows. Then it tries `VALIDATE CONSTRAINT`. If existing rows violate it, it stays
   `NOT VALID` and the migration prints a `NOTICE` naming it. **No row is changed or deleted.**
3. **Widen, never narrow.** Where the narrow crisis CHECK exists by name (databases built from migrations), it is
   replaced by the wide one, and the old definition is kept in the constraint's comment.
4. **Marked.** Every constraint 090 adds or widens carries a comment starting `F-24 090:`. That is how the down
   migration finds exactly what 090 did.
5. **Fail closed on surprises.** A constraint with the same name but an unexpected definition stops the migration
   with an error rather than guessing.

`090_restore_migration_constraints_down.sql` drops each constraint commented `F-24 090: added`, and puts back each
narrow CHECK from its `F-24 090: widened from …` comment. Constraints that existed before 090 are untouched.

**Read-only preflight:** `scripts/f24-preflight.sql` counts, for each of the 55 constraints, the existing rows that
would violate it, plus duplicates for the held UNIQUE constraints. It writes nothing. Run it on production before
deploying 090: a non-zero count means that constraint will stay `NOT VALID` until the rows are dealt with (D4).

## 4. Deletion behaviour

- **Account deletion:** unchanged in what it deletes. The only change is that suppression rules go before crisis
  events. It is proven by `account-deletion.system.test.ts` on a database with the constraints. Its fixture now
  gives restored CHECK columns valid values, and keeps cross-row references inside the family, as the app does.
- **Synthetics reset** (`server/storage/db/synthetics.ts:308`) deletes child profiles. The restored
  `child_id … ON DELETE CASCADE` keys now remove those children's rows, which today are left orphaned. That was the
  original F-24 concern. It concerns synthetic accounts only.
- **Rows already orphaned** (for example by earlier synthetics resets): `ON DELETE CASCADE` can't reach them,
  because their parent is gone. The preflight counts them. Removing them is D4.

## 5. Decisions for the owner

| # | Decision | Recommendation |
|---|---|---|
| D1 | Restore the three `care_plan_item_id … ON DELETE SET NULL` keys, accepting that after a plan replace an old report shows on the new item for the same idea? | Not yet. Decide the intended behaviour first. If it is "never carry over", the key needs a different design (keep the item, or record the replace) |
| D2 | `public.therapist_child_links UNIQUE (therapist_id, child_id)` | First a system test for re-link after revoke. If re-linking must work, re-activate the revoked link instead of inserting |
| D3 | `crisis_suppression_rules UNIQUE (child_id, trigger_type)` | Restore it together with an `ON CONFLICT` upsert, after the preflight shows no duplicates |
| D4 | Rows the preflight finds that violate a restored constraint, for example orphans whose child is gone | Review the counts. Delete orphaned child-keyed rows through a reviewed, separate script, never inside a migration |
| D5 | Drizzle parity: declare the restored constraints in `shared/schema.ts` so push creates them too | Yes, as a follow-up PR. Until then, `db:push --force` on an *existing* database could drop constraints it doesn't know about. The documented upgrade path never runs push |

## 6. Tests

- **`test/system/restored-constraints.system.test.ts`** (new, runs in the CI system job after push and migrate).
  - It reads 090's own list and checks that each of the 55 definitions is on its table and validated.
  - Allow and deny cases name the constraint that refused:
    - a crisis from the child's safety signal is accepted;
    - an unknown trigger is refused by `crisis_events_trigger_type_check`;
    - a crisis for a missing child is refused by `crisis_events_child_id_fkey`;
    - a tablet event for a missing child is refused by `tablet_events_child_id_fkey`.
- **`test/system/account-deletion.system.test.ts`.**
  - Its fixture gives the restored CHECK columns valid values, and points cross-row references within the family.
  - Unchanged assertions: deleting family A leaves nothing of A and all of B.

## 7. Results (2026-12-21, throwaway Postgres 17 on 127.0.0.1:55432, L1)

**Upgrade and rollback.** Run on database P: push, then every migration but 090, with one family seeded.

| Check | Result |
|---|---|
| `scripts/migrate.sh` applies 090 | 55 constraints added and validated, no violating rows |
| 090 run again | Succeeds; schema identical |
| Down | Succeeds; schema identical to before 090 (`pg_dump -s`) |
| Up after down | Succeeds; schema identical to the first apply |
| Probes after 090 | Safety-signal crisis and snapshot accepted; unknown trigger, unknown output mode and missing child refused by the named constraint |

**Existing bad data.** One orphaned snapshot whose child is gone was inserted before 090.
- 090 leaves exactly that key `NOT VALID` and prints a `NOTICE`.
- The row is untouched.
- The key still refuses new orphans.
- The preflight counts it.

**A database with 11 CHECK violations** (placeholder rows left by earlier test runs):
- 090 applies;
- those 11 stay `NOT VALID`;
- every row is identical before and after;
- the preflight's non-zero rows are exactly the constraints 090 leaves `NOT VALID`.

**A migration-built database** with the narrow crisis CHECKs:
- 090 widens only those 2;
- a safety-signal crisis is then accepted;
- down restores the narrow CHECKs exactly.

**System suite, P plus 090:** 22 files passed, 1 skipped (97 tests passed, 7 skipped). The new guard test fails
4 of 6 on P without 090 and passes 6 of 6 with it.

**Mutations, 10 of 10 killed:**

| Mutant | Caught by |
|---|---|
| No skip of an existing equal constraint | Re-run fails |
| Crisis CHECK not widened | Safety-signal probe |
| Added valid at once (no `NOT VALID`) | Orphan case: migration fails |
| Never validated | 55 left `NOT VALID` |
| No comment marker | Count 0; down no longer exact |
| Down does not restore the narrow CHECK | Migration-built down differs |
| Down drops nothing | Down schema differs |
| Preflight never counts foreign-key rows | Orphan count |
| Preflight never counts CHECK rows | Preflight vs `NOT VALID` set |
| Deletion order fix reverted | `account-deletion.system.test.ts`: `crisis_suppression_rules_created_by_event_fkey` |

**Not done here:**
- the preflight on production (owner, D4);
- hosted CI (L2);
- the five held constraints (D1–D3).
