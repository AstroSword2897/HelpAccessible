# Recommendation lineage and plan-first status (Package 2): intended behaviour

This is Package 2 of the caregiver feedback consolidation (ADR-019). It closes REMAINING_WORK_PLAN P0-5 and P0-6.

## Problem (verified on `main` @ `5055951`)
- **Snapshots record every generated idea.** When a caregiver adopts ideas, the outcome snapshot's `recommendationIds` holds *every* generated recommendation (`registerBehaviorRoutes.ts:474`), including ideas the caregiver never saw and ideas the safety gate refused.
  - Crisis `recommendation_neglect` (`crisisEngine.ts`) reads it as "adopted and not done".
  - Rule effectiveness (`ruleEffectiveness.ts`) reads it as "seen".
- **A completion counts as practising even outside the plan.** `outcomeCalibration.ts` returns `practising` for any completion in the last 7 days *before* checking the care plan. The card then shows "Going well" and "Your goal" for an idea that was never adopted.

## Intended behaviour

### Snapshot lineage
Each apply snapshot gains `recommendationLineage` (migration `086_outcome_snapshot_lineage`). Every state is recorded separately:

| Field | Meaning | Source in the apply route |
|---|---|---|
| `recommendationIds` (unchanged) | **generated**: every recommendation the BLM produced | `recs.recommendations` |
| `displayed` | the ideas the caregiver's page showed | the `interventionIds` the client sends (the shown cards); empty when an older client sent none |
| `selected` | what the caregiver chose to adopt | the requested ids (or ranks) |
| `gateAllowed` | selected and allowed by the safety gate | `splitByGate().allowed` |
| `gateRefused` | selected but refused by the gate | `splitByGate().refused` |
| `applied` | saved as new care-plan items | the inserted items |
| `inPlan` | **every active care-plan intervention after this apply** (adopted now or earlier) | `listCarePlanItems` after the insert |

### Consumers

| Consumer | Before | After |
|---|---|---|
| **Crisis `recommendation_neglect`** | an id in `recommendationIds` across the last 2 fresh snapshots, not completed since first seen | an id in **`inPlan`** across the last 2 fresh snapshots, not completed since it was first in the plan. An idea that was never adopted (unseen, unselected or refused) **can never count as neglected**. The idea must also be **in the care plan now**: snapshots are written only on apply, so an idea removed from the plan since then is never flagged. |
| **Rule effectiveness** (`ruleEffectiveness.ts`, "children who saw a rule at an apply") | `recommendationIds` | **`displayed`** |
| **Engine context** (`recommendationCountsSince28d`, `behaviorPhase3.ts`) | `recommendationIds` | **unchanged**: it's a BLM input, and changing it would change BLM behaviour |

**Snapshots written before migration 086** have an empty lineage:
- they never produce a neglect signal;
- they don't count in the rule-effectiveness denominator.

This is deliberately conservative (no false neglect). Neglect detection resumes from the first two snapshots taken after deployment.

**Known limits (by design):**
- **No snapshot, no lineage.** A snapshot is written only when the gate allows at least one new item. An apply where everything was refused, already in the plan or a duplicate records no lineage.
- **Older clients.** A client that sends ranks instead of ids records `displayed: []`, so the rule-effectiveness denominator undercounts those applies until clients send ids. Overview already does.

### Intervention status (plan first)
- `outcomeCalibration.interventionFeedback` checks the care plan **first**. An idea not in the plan is `new`, whatever its completions; `lastCompletedAt` is still reported.
- Only a plan item can be `in_plan`, `practising` (attempted in the last 7 days) or `stalled`.
- **One definition:** the status vocabulary is defined once (`shared/behavior/feedbackContract.ts`). `interventionRules.ts` uses its schema, and `outcomeCalibration.ts` uses its `z.infer` types.

### Caregiver card (approved copy, ADR-019)

| Status | Card label | Goal line |
|---|---|---|
| `new` | "Suggested" | "Suggested goal:" |
| `in_plan` | "In your plan" | "Your goal:" |
| `practising` | "Tried recently" | "Your goal:" |
| `stalled` | "Needs review" | "Your goal:" |

"Going well" is removed: a completion records an attempt, not a result.

## Governance
- **Walled files** (`engine/outcomeCalibration.ts`, `interventionRules.ts`) change, so this PR bumps the rule set and adds a wall exception with `approvedBy: ""` for **the owner to fill**.
  - The bump is to `blm-ruleset-9`, provisionally: #278 holds 7 and the single-event PR holds 8. Whichever walled PR merges later takes the next free number.
  - The rule fingerprint is unchanged (no rule, threshold or outcome constant changed). The bump marks the change in output and refreshes the cache key.
- **Migration `086`:** `085` is held by #280.
- **Copy:** owner-approved (2026-11-22).
- **Merge:** not without the owner's approval.

## Responsibilities

| Module | Responsibility |
|---|---|
| `shared/behavior/feedbackContract.ts` | Lineage schema; status vocabulary; card labels |
| `server/routes/registerBehaviorRoutes.ts` (apply) | Record each lineage state |
| `server/storage/{db,memory}/behavior.ts`, `shared/schema.ts`, migration 086 | Persist the lineage |
| `server/crisisEngine.ts` | Neglect on adopted (`inPlan`) ideas only |
| `server/storage/{db,memory}/ruleEffectiveness.ts`, `shared/behavior/ruleEffectiveness.ts` | Denominator from `displayed` |
| `shared/behavior/engine/outcomeCalibration.ts` | Plan-first status |
| `client/src/components/behavior/RecommendationCard.tsx` | Card label and goal line from the status |
