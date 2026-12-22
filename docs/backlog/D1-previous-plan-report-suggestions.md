# D1: a report from a previous plan is held as a suggestion

Status: implemented (L1), awaiting review. Owner decision D1 from F-24
(`docs/backlog/F-24-restore-migration-constraints.md` on PR #333), 2026-12-21.

## 1. The question and the decision

F-24 restores the migrations' foreign keys. Three of them are
`care_plan_item_id … REFERENCES care_plan_items(id) ON DELETE SET NULL`, on:
- `caregiver_outcome_reports`;
- `intervention_completions`;
- `therapist_reviews`.

Replacing a plan (`POST /api/care-plan/items`) deletes the child's plan items and inserts new ones. With the key in
place, a caregiver's report about an old item loses its item and becomes a report "about the idea, with no item". The
Overview then shows it on the **new** item for the same idea as if it were about that item
(`latestReportForItem`, `client/src/lib/caregiverGuidance.ts`). A "Didn't help" from the old plan would also move the
new item to *Needs review*.

**How the same idea comes back.** The replace route takes no idea on its new items (`api.carePlanItems.replace`), so
a replaced plan's items never name one. An item for the same idea comes back later, when the caregiver adds that idea
from *What to do next* ("Add to care plan"). Until then the idea sits in *What to do next*, which is where the
caregiver plans.

The question put to the owner: after a plan is replaced, should a caregiver's report about an old plan item show on
the new item for the same idea?

> **Owner, 2026-12-21:** "Yes, however hold it as a suggestion within the actual planning phase and state that it was
> from a previous plan and state the plan itself."

## 2. Intended behaviour

1. **The report keeps where it came from.** When a plan is replaced, each report about one of the replaced items
   records:
   - the item it was about (`previous_plan_item_id`);
   - the replace that removed it (`previous_plan_replace_id` → `care_plan_replace_audit`).

   Its `care_plan_item_id` becomes empty, as the key's `SET NULL` would do. The app records this **before** it deletes
   the items, so the same thing happens whether or not the database has the foreign key. Today a database built by
   `db:push` lacks it, and one built from the migrations has it.
2. **It is never a report about the new item.** A report from a previous plan:
   - is not the new item's "You said: …";
   - does not move the new item to *Needs review*.

   Only a report that names the item, or a report about the idea that was never about any plan item, does those
   things (unchanged).
3. **It is shown as a suggestion where the caregiver plans.** In the Overview's "This week" section, the newest
   previous-plan report for an idea is shown, once:
   - on the plan item for that idea, under *In your plan* or *Needs review*, when the idea is in the current plan;
   - on the idea's card in *What to do next*, when the idea is not in the plan.
4. **It says it is from a previous plan, and names that plan.** The suggestion reads, for example:

   > **From a previous plan** · You said: Helped (Mon, Dec 7)
   > That plan was replaced on Mon, Dec 14. It had: Use a visual timer; Offer two choices; Show what's coming.

   - The plan is shown by the goals it had, taken from the replace record (`care_plan_replace_audit.prior_items_json`).
     A plan has no name of its own: it is the set of items the caregiver had.
   - It lists at most 5 goals, then "and N more".
   - If the replace record no longer exists, the suggestion still says "From a previous plan" and leaves out the plan
     line. It never shows as a report about the new item.
5. **Nothing is decided for the caregiver.** The suggestion changes no placement, no plan item and no report. The
   caregiver can report on the new item in the usual way.

**Unchanged:**
- **Completions** are matched by idea, not by item, for "Last done", so the key changes nothing there.
- **Therapist reviews:** an open request is matched to its item by id only (`openRequestFor`), so a review about a
  removed item is not carried over either.
- **New reports:** the route still requires that a named item belongs to the child and is for the same idea.

## 3. Data

**Migration `091_caregiver_report_previous_plan.sql`, with a down migration,** adds to `caregiver_outcome_reports`:

| Column | Type | Meaning |
|---|---|---|
| `previous_plan_item_id` | `integer` NULL, no key | The id of the removed item. Ids are never reused, so this stays unambiguous. It has no key because the item is gone |
| `previous_plan_replace_id` | `integer` NULL, `REFERENCES care_plan_replace_audit(id) ON DELETE SET NULL` | The replace that removed it |

- **`SET NULL`, not `NO ACTION`.** Account deletion removes `care_plan_replace_audit` before
  `caregiver_outcome_reports` (`server/accountDeletion/childDataTables.ts`). With `NO ACTION`, deleting a family with
  such a report would fail: the same class of fault F-24 fixed for crisis suppression rules.
- **Parity.** The key is declared in `shared/schema.ts` too, under the same name
  (`caregiver_outcome_reports_previous_plan_replace_id_fkey`). So `db:push` creates it, and the migration's
  `IF NOT EXISTS` doesn't silently skip it (the F-24 lesson).
- **Number.** 091, because 089 (#318) and 090 (#333) are taken. The numbering gate allows the gap.
- **Down migration restores what the report held before.** Before 091, replacing a plan on a database with no key on
  `care_plan_item_id` (built by `db:push`) left the report's item id in place, so the report never showed on a new
  item. On a database with the key, `SET NULL` cleared it. The down migration therefore:
  - with **no** foreign key on `care_plan_item_id`: copies `previous_plan_item_id` back into `care_plan_item_id`
    where that is empty, then drops the columns. Without this, a rollback would turn every previous-plan report into
    a report about the idea with no item, and it would show on the new plan's item, which D1 prevents;
  - with a key there (valid or `NOT VALID`): leaves `care_plan_item_id` empty, as `SET NULL` had left it, because
    the old item id would be refused.

  The marker columns are dropped either way. Nothing else is changed.

## 4. What each piece does

| Piece | Responsibility |
|---|---|
| `replaceCarePlanItems` (`server/storage/db/behavior.ts`, `server/storage/memory/behavior.ts`) | In the same transaction, **before** deleting the items: stamp each report about a prior item with `previous_plan_item_id` and clear `care_plan_item_id`. After the audit row is written, set `previous_plan_replace_id` on those reports |
| `listLatestCaregiverOutcomeReports` (db and memory) | The newest report per (idea, plan item, **previous plan item**), so a previous-plan report never hides, or is hidden by, a report that was never about an item |
| `listCarePlanReplaceAudits(childId, ids)` (new, db and memory) | Loads the replace records named by reports, **for that child only** |
| `registerOutcomeReportRoutes` GET | Adds `previousPlan` to each report: `null`, or `{ planItemId, itemGoal, replacedAt, goals }` |
| `outcomeReportSchemas.ts` | The wire shape. `previousPlan` is required and nullable. `VERSION_OUTCOME_REPORTS` goes to 1.1.0 |
| `caregiverGuidance.ts` | `latestReportForItem` ignores previous-plan reports. New `previousPlanSuggestionFor(interventionId, reports)` |
| `PlanParts.tsx`, `NextPart.tsx` (+ `RecommendationCard`) | Show the suggestion (§2.4), using the copy from one place, `previousPlanCopy` in `caregiverGuidance.ts` |

## 5. Governance

- **ADR-019 §4 (unchanged):** a caregiver report is outcome context, never a BLM, crisis or rule-effectiveness input.
  The suggestion is display only. The isolation test (`shared/behavior/outcomeReportIsolation.test.ts`) still
  applies.
- **Privacy:**
  - The goals shown are the caregiver's own text, from the child's own replace record, on a caregiver-only route
    that checks ownership.
  - The replace records are loaded by child id **and** id, so one family's record can't be read through another
    family's report.
- **Copy:** plain, non-clinical words. `check:banned-copy` must pass.
- **F-24:** once this lands, #333's 090 can restore the three `care_plan_item_id` keys, because the app no longer
  depends on whether they exist. That is a separate change, after this merges.

## 6. Tests (written first, red before the code)

| Test | Proves |
|---|---|
| Route on memory storage: replace stamps the report and clears its item; a report that never named an item, on the same idea, is untouched and kept apart in `latest`; the list names the replaced plan | §2.1, §4 |
| System (Postgres, real routes, **with the `SET NULL` key added**): report on item A, replace with item B for the same idea, GET → the report has no item, `previousPlan` names A, its goal and the old plan's goals | §2.1 runs before the key fires |
| System: another family's report can't surface this family's replace record | §5 privacy |
| `caregiverGuidance`: `latestReportForItem` ignores a previous-plan report; placement doesn't move the item to *Needs review* for a previous-plan "Didn't help"; the suggestion picks the newest | §2.2, §2.3 |
| Component: a plan item shows "From a previous plan", the report and the old plan's goals, and not "You said" for it; an unplanned idea card shows the same; with no replace record, the plan line is left out | §2.3, §2.4 |
| Account deletion system test (existing) passes with the new key | §3 `SET NULL` |

**Mutation checks** (10, results in §8):
- Postgres: stamping after the delete; latest grouped without `previous_plan_item_id`; audits loaded without the
  child filter;
- memory: no stamping on replace; latest grouped without `previous_plan_item_id`; audits loaded without the child
  filter;
- client: `latestReportForItem` accepting previous-plan reports; no suggestion on the plan item; the plan line shown
  without naming the plan; the idea card without the suggestion.

## 7. Not in scope

- **Carrying the report over.** For example, an "Apply to this item" button. The owner asked for a suggestion. A
  carry-over action can be added if wanted.
- **`deleteBehaviorDataForChild`** (BLM golden-path verification only) deletes items without a replace record.
  Unchanged.

## 8. Results (L1, 2026-12-21)

| Check | Result |
|---|---|
| New tests before the code | 11 failing (rules, components, route on memory storage) |
| After | All pass. Unit suite: 485 files passed, 4 skipped (6,235 tests passed). System suite on push + migrations: 23 files passed, 1 skipped (98 tests passed, 7 skipped) |
| Migration 091 (`~/HelpAccessible-local-ci/f24/check091.sh`) | 9 of 9: push and the upgrade of a database built from `main` give the same key and columns; re-run, down and re-apply leave the schema exact; down puts a previous-plan report's item id back where there is no key on `care_plan_item_id`, and leaves it empty (and succeeds) where there is one |
| Mutations (`~/HelpAccessible-local-ci/f24/mutate-d1.sh`) | 10 of 10 killed, each by its own assertion (the list in §6) |
| tsc, ESLint (changed files), `check:banned-copy`, migration-number gate | Pass |
