# Rule effectiveness (plan 2.2)

A read-only report on how each BLM rule performs once families use it. It feeds a clinician's review and nothing
else: it never changes what the BLM selects, how the gate decides, or what a family sees. A rule changes only
through a new `RULESET_VERSION` that a BCBA re-signs (plan 2.1, 2.2c).

Outcomes here are **associated with** a rule, never caused by it: a child's week is shaped by far more than one
suggestion. The report and every response say "associated with", never "caused by".

## Definitions (constants in `shared/behavior/ruleEffectiveness.ts`)

- **Rule key:** `(ruleset_version, rule_id)`.
  - `rule_id` is the BLM's `${patternId}→${interventionId}`, stored on the care-plan item as `source_rule_id`. It is
    the pair a BCBA signs.
  - `ruleset_version` is stamped on the care-plan item and the outcome snapshot at apply time (migration 080).
    Rows from before 080 have none and are reported as `unrecorded`; they are not back-filled.
- **Cohort:** rule-engine care-plan items with that rule key, grouped by the ISO week (Monday, UTC) of `applied_at`.
- **Maturity:** an item is mature 28 days after `applied_at` (the BLM window). A cohort week is **closed** once its
  last possible item is mature: week start + 7 + 28 days.

| Measure | Per rule key and cohort week |
|---|---|
| `recommended` | Children (counted once per week) with an outcome snapshot in the week whose `patternIds` include the rule's pattern and whose `recommendationIds` include its intervention. **Snapshots are written only when a caregiver applies suggestions**, so this counts how often the rule was on screen at an apply, not every time it was shown |
| `applied` | Care-plan items applied in the week from this rule |
| `practising` | Applied items with a completion of the intervention between `applied_at` and the review date |
| `stalled` | Applied items whose review date has passed with no completion between `applied_at` and the review date (the C-2 "stalled" predicate, evaluated at the review date) |
| `improving` | Mature items where the child's high-severity ABC count in the 28 days after `applied_at`, minus the 28 days before, is ≤ −2 (`OutcomeCalibration.adverseHighCountDelta`) |
| `adverse` | Mature items where that difference is ≥ +2 |
| `neutral` | Mature items that are neither |
| `households` | Distinct caregiver accounts among the applied items |

ABC events carry no pattern, so the high-severity count is the child's whole count, as the engine's own adverse
check (`detectPossibleAdverse`) uses.

| Rate | Formula | Denominator stated as |
|---|---|---|
| `apply_rate` | applied / recommended | `recommended` |
| `practising_rate` | practising / applied | `applied` |
| `stall_rate` | stalled / applied items past their review date | `past_review` |
| `improving_rate`, `adverse_rate` | improving / mature, adverse / mature | `mature` |

**Small cells.** Weekly counts are stored as computed. They contain no ids, and only an operator reads them. On
every response and report:
- a week with fewer than 10 applied items, or fewer than 5 households, shows its counts as suppressed;
- a trailing window shows rates only with at least 20 mature items from at least 5 distinct households.

(The plan said to null the counts when storing them. Storing them and suppressing on release keeps trailing windows
computable, and nobody can recover an individual from what is released.)

**No differencing (D-20, 2026-10-29).** A window minus the weeks released for the same rule gives the window's items in
withheld weeks. When that remainder holds 1–9 applied items, or fewer than 5 distinct households, the window's counts
and rates are withheld too (`withheld: "differencing"`). An ineligible window says `withheld: "ineligible"`.
(`windowRemainder` and `releaseWindow` in `shared/behavior/ruleEffectiveness.ts`.)

## Clinician review triggers (2.2b; the owner confirms the numbers)
A rule key is flagged when, over its trailing 8 closed weeks, the window is eligible (above) and any of these holds:
- `stall_rate` ≥ 50 %;
- `adverse_rate` ≥ 20 % **and** `adverse_rate` > `improving_rate`;
- `apply_rate` ≤ 10 % with `recommended` ≥ 50.

A flag is recorded once per (rule key, trigger, window end). Nothing changes automatically.

**When the job runs:** once after startup, at a random delay of up to 10 minutes, then daily
(`scheduleRuleEffectivenessJob`). Before D-20 it ran only every 24 hours, so a deployment more often than daily meant
it never ran. A storage lock makes overlapping runs safe.

## Clinician actions (2.2c)
Each is recorded on the flag (status, reviewer, decision, date):
- **keep**;
- **adjust:** the rule changes under a new `RULESET_VERSION` and is re-signed;
- **retire:** its sign-off is removed from `release/blm-signoffs.json`, so the gate refuses the pair.

## History is never rewritten
- A cohort week is written once, when it closes, and never updated. Open weeks are never stored.
- A correction is a new row with `revision + 1` and a `revision_reason`; reads take the highest revision.
- Deleting an account does not change closed weeks: they hold counts only (V1 data governance: aggregate, no ids).

## Access
`GET /api/behavior/rule-effectiveness` answers only with the operator token (`x-auxel-operator-token`, matching
`OPERATOR_API_TOKEN`), and 404 when no token is configured.
- It returns closed weeks and fixed trailing 8-week windows, with the small-cell rules applied, plus the flags.
- It takes no filters and has no per-child or per-household view, so nobody can subtract two answers to recover a
  family.
- Each response states its denominators and the items excluded (not yet mature, or no review date).

The clinician report is `npx tsx scripts/rule-effectiveness-report.ts`, run with operator database access.
