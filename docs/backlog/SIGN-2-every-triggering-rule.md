# SIGN-2: an idea needs a sign-off for every rule that triggered it

**Owner decision (2026-12-22):** "Every triggering rule must be signed. If even one rule remains unsigned, reject the
idea." Milestone M0. Follows SIGN-1 (`SIGN-1-signed-pairs.md`).

## The defect
One idea (an intervention) can be triggered by more than one pattern. The rule engine then merges them into one card
whose `trace` lists every rule (`interventionRules.ts`, the `existing.trace.push(step)` branch). Eight of the ten
interventions can be triggered by two or three patterns. For example, PRE_TRANSITION_VISUAL_SCHEDULE is triggered by
both A_B_HIGH_CORRELATION and A_B_HIGH_CORRELATION_ESCALATING.

The sign-off check looks at one rule only:
- **Cards** (`server/behaviorGate.ts`, `gateRecommendations`): only `rec.trace[0].ruleId`.
- **Apply** (`splitByGate` and `commitCarePlanChoices`): only the item's `sourceRuleId`, which `carePlanPatch.ts`
  sets to the same first rule.

So when the first rule is signed and a second one is not, production shows the idea as signed and adds it to the care
plan.

## Behaviour after the fix
- **The triggering rules of an idea** are every distinct `ruleId` in its `trace`, plus `pattern→intervention` for every
  pattern in `triggeredByPatterns`. Listing both means a pattern named as a trigger counts even if its trace step were
  missing. When both are empty, the list is `unknown→<intervention>`, which is never signed (today's fallback), so an
  idea with no named trigger can never pass as signed.
- **The idea counts as signed only when every one of those rules is signed** for the current rule-set version. One
  unsigned rule makes the whole idea unsigned.
- **An unsigned idea is handled exactly as today (SIGN-1); no environment rule changes:**
  - Production refuses it: `eligible: false`, reason `unsigned_rule`. It is hidden from parents
    (`recommendationDisclosure.ts`) and not added at apply.
  - Development, test and staging keep it usable, labelled `unsigned_rule` (shown as a draft).
  - The owner switch `BLM_SHOW_UNSIGNED_IN_PRODUCTION=1` labels instead of refusing, as today.
  - Interpretation, for the owner to confirm: "reject" means the existing unsigned handling above. Making staging refuse
    as well would be a separate change.
- **Apply uses the same list as the card.** The route already has the current ideas (`loadBehaviorRecommendations`),
  so it passes each idea's triggering rules to the gate. A caregiver who posts an idea's id directly, even one the card
  showed as refused, gets `gate_refused (unsigned_rule)`. The refused choice is still logged through `commit()`
  (ADR-004).

## Owner answer (2026-12-23): staging refuses too
Asked "Should staging refuse too?", the owner answered yes.
- **Staging enforces sign-off like production:** `AUXEL_ENV=staging` is no longer in the list of environments that only
  label (`NON_PRODUCTION_ENVIRONMENTS` in `signedPairs.ts`). An unsigned idea is refused there with `unsigned_rule`.
- **Development, test and local still label** unsigned ideas as drafts, so engineering can work with them.
- **`BLM_SHOW_UNSIGNED_IN_PRODUCTION=1` still labels instead of refusing wherever sign-off is enforced**, staging
  included. It stays the owner's one switch.
- **Tests:**
  - `AUXEL_ENV=staging` enforces, even with `NODE_ENV=production`, where it used to label.
  - The route tests show staging refusing and development labelling.
  - The override-log test uses development as the environment where nothing is enforced.

## What does not change
- No database, migration or stored-data change. `care_plan_items.source_rule_id` still stores the first rule
  (`carePlanPatch.ts`), so rule-effectiveness reports and the patch digest are unchanged.
- No new reason code. The client already reads `unsigned_rule` from the server, so no client change is needed.
- The sign-off file format (`release/blm-signoffs.json`), the strength rule and the version rule are unchanged.
- No walled file is touched (`interventionRules.ts` and `shared/behavior/engine/*` are only read).

## Responsibilities
| File | Responsibility |
|---|---|
| `server/behavior/signedPairs.ts` | `withSignoff(decision, ruleIds)`: unchanged if the list is empty (not a BLM idea) or every rule is signed; otherwise today's unsigned handling |
| `server/behaviorGate.ts` | `triggeringRuleIds(rec)` builds the list. `gateRecommendations` uses it for cards. `ruleIdsByIntervention(recs)` gives apply the same lists. `splitByGate` and `commitCarePlanChoices` take that map, falling back to the item's `sourceRuleId` only for an id the map lacks |
| `server/routes/registerBehaviorRoutes.ts` | Apply builds the map from the recommendations it already loaded and passes it to both gate calls |

## Tests (red first; allow and deny cases; each asserts the reason)
- **`signedPairs.test.ts`:**
  - Every rule signed passes unchanged.
  - One unsigned rule, first or later in the list, refuses in production with reason `unsigned_rule`.
  - The same case is labelled (still eligible) in staging.
  - An empty list passes unchanged.
- **`behaviorGate.test.ts` (new):** `triggeringRuleIds`
  - removes duplicates (one rule can appear once per pattern instance);
  - adds a pattern from `triggeredByPatterns` that has no trace step;
  - gives `unknown→X` when there is nothing.
- **`registerBehaviorRoutes.signoffEveryRule.test.ts` (new):** real pipeline, real gate, and a test sign-off file. The
  file signs only the first rule of PRE_TRANSITION_VISUAL_SCHEDULE, and both rules of
  PAIR_ESCAPE_LOOP_WITH_REQUESTING. A fixture check first proves that each idea has two different rules.
  - Production cards: PRE_TRANSITION_VISUAL_SCHEDULE is refused (`unsigned_rule`); PAIR_ESCAPE_LOOP_WITH_REQUESTING is
    allowed.
  - Production apply of both ids:
    - Only PAIR_ESCAPE_LOOP_WITH_REQUESTING is inserted.
    - PRE_TRANSITION_VISUAL_SCHEDULE is skipped as `gate_refused` with `unsigned_rule`.
    - The decision log records it as refused and not applied.
    - The care plan holds only the signed idea.
  - Staging: PRE_TRANSITION_VISUAL_SCHEDULE stays eligible and is labelled `unsigned_rule`.

## Mutation checks
| # | Mutant | Must be caught by |
|---|---|---|
| 1 | Cards check only the first rule again | route test, production cards |
| 2 | Apply ignores the map and uses `sourceRuleId` | route test, production apply |
| 3 | The decision log ignores the map | route test, decision log |
| 4 | `withSignoff` uses "some signed" instead of "every signed" | `signedPairs.test.ts` and the route test |
| 5 | `triggeringRuleIds` ignores `triggeredByPatterns` | `behaviorGate.test.ts` |
| 6 | `triggeringRuleIds` drops the `unknown→X` fallback | `behaviorGate.test.ts` |
