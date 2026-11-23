# ADR 019: Feedback contract and ownership

**Status:** Proposed, for the owner's approval (2026-11-22).

**Context:** caregiver feedback consolidation, Package 1 of 6. The review was made against `main` @ `3b33bad`, with its findings re-checked against `main` @ `5055951`.

## Context

AuXel has several feedback loops, each built for its own purpose:
- the BLM recommendation loop;
- the Learner Journey;
- crisis detection;
- progress reporting;
- rule-effectiveness monitoring;
- instructional review;
- RAG evidence marks;
- pronunciation corrections;
- adaptive UI telemetry.

Keeping these as separate modules is right. What is missing is a **contract**: the boundaries between observing, interpreting, recommending, acting and reporting outcomes are not enforced, and three verified problems follow from that.

1. **Two systems tell caregivers what to do.**
   - The Learner Journey (`shared/behavior/journey/feedback.ts`, `server/journeyEngine.ts`) produces its own next steps, behaviour-function hypotheses and the R5 "reinforcer satiation" summary, outside the BLM's sign-off gate.
   - The BLM produces gated recommendations.
   - Both appear on Overview, next to a third advice surface (the weekly support plan).
2. **One snapshot field carries several meanings.**
   - The apply snapshot's `recommendationIds` holds *every* generated recommendation (`registerBehaviorRoutes.ts`), including ideas the caregiver never saw and ideas the gate refused.
   - Crisis `recommendation_neglect` (`crisisEngine.ts`) and rule effectiveness (`ruleEffectiveness.ts`) both read it as if it meant "seen" or "adopted".
3. **Completion is shown as success.**
   - `outcomeCalibration.ts` returns `practising` for any recent completion, *before* checking the care plan.
   - The card shows that as "Going well" and "Your goal", even for an idea that was never adopted.

The intervention-status vocabulary is also defined twice: as a TypeScript type in `outcomeCalibration.ts` and as a Zod schema in `interventionRules.ts`.

## Decision

### 1. Ownership: one owner per output

| Layer | Owns | Owner modules |
|---|---|---|
| **Observation** | Original events, timestamps, reporter/source, corrections, data quality | ABC events, tablet events, skill sessions, pronunciation corrections |
| **Interpretation** | Descriptive metrics and approved analytical interpretations | Progress analytics, Learner Journey skill states, BLM pattern detection |
| **Decision and approval** | Recommendation eligibility, clinical sign-off, instructional approval | The BLM (`interventionRules.ts`), the safety gate (`behaviorGate.ts`), the instructional review queue |
| **Action** | What the caregiver accepted and what was saved | Care plan, applied configuration, approved instructional changes |
| **Outcome** | Implementation records, and separately reported outcomes | Completions; caregiver outcome reports (Package 4) |
| **Presentation** | What each audience sees and can do | Overview, Progress, Visit Packet, Therapist Dashboard, child tablet |

**Rules that follow from the table:**
- **Only the BLM, behind the safety gate, issues caregiver-facing behavioural support recommendations.**
  - The Learner Journey reports skill progress, milestones and learning history.
  - Its next steps, function hypotheses and R5 summary don't reach caregivers in V1 (owner decision, 2026-11-22; Package 3). The calculations stay in code.
- **The instructional review queue** is the only approval surface for instructional changes. Adaptive explainability explains; it never approves.
- **RAG evidence marks** stay a separate loop. They never feed BLM eligibility, priority or order (ADR-015).
- **Crisis detection and SOS** are an independent safety path. They may read explicitly permitted state, but never treat a missing completion, or an idea the caregiver never adopted, as neglect.

### 2. Recommendation lineage: six distinct states

| State | Meaning |
|---|---|
| `generated` | Produced by the BLM pipeline |
| `displayed` | Actually rendered to the caregiver |
| `selected` | Chosen by the caregiver to adopt |
| `gate_allowed` | Selected and allowed by the safety gate |
| `gate_refused` | Selected but refused by the gate |
| `applied` | Saved as a care-plan item |

Snapshots record each state separately (Package 2). Every consumer reads the state it means:
- crisis neglect reads `applied` only;
- the rule-effectiveness denominator reads `displayed`.

### 3. Intervention status, and what the caregiver sees

- **One status vocabulary** (`new`, `in_plan`, `practising`, `stalled`), defined once in Zod with its type derived by `z.infer`.
- **The care plan is checked first.** Only a care-plan item can be `in_plan`, `practising` or `stalled`.

Caregiver card states (approved copy, 2026-11-22):

| Card state | Label | When |
|---|---|---|
| `suggested` | "Suggested" | Not in the care plan (status `new`) |
| `in_plan` | "In your plan" | In the plan, no recent attempt |
| `tried_recently` | "Tried recently" | In the plan, attempted in the last 7 days |
| `needs_review` | "Needs review" | In the plan, not tried by its review date |

"Going well" is retired: a completion records an attempt, not a result.

### 4. Caregiver outcome reports (Package 4)

These are separate from completion. Approved options (2026-11-22):

| Report | Label |
|---|---|
| `tried` | "Tried it" |
| `helped` | "Helped" |
| `did_not_help` | "Didn't help" |
| `not_a_fit` | "Not a fit" |
| `needs_support` | "Needs support" |

A caregiver's report is outcome context, not clinical validation or proof of cause. **It never changes BLM eligibility, ranking or confidence.**

### 5. Professional review (Package 5)

A therapist review channel records:
- review requested;
- reviewed;
- concern identified;
- suggested adjustment;
- caregiver informed;
- caregiver decision.

The caregiver owns the plan. A therapist's review never edits it silently.

### 6. Invariants (each needs a test)

1. A generated recommendation is not a displayed one.
2. A displayed recommendation is not an adopted one.
3. An adopted recommendation is not proof of effectiveness.
4. A completion is not proof the child benefited.
5. A missing event is not proof that something didn't happen.
6. A learner-progress observation is not an intervention recommendation.
7. A crisis alert is not a substitute for ordinary caregiver feedback; an unseen, unselected or refused idea can never be "neglected".
8. A caregiver's report is not clinical validation, and never changes BLM decisions.
9. A therapist's review never silently changes caregiver-owned settings or plans.
10. Talk/AAC availability never depends on recommendation or feedback state (INV-1).

## Consequences

- **This PR is docs plus contract types only:** `shared/behavior/feedbackContract.ts`. No behaviour changes and no BLM-walled files, so no rule-set bump.
- **The other packages, each its own PR:**

| Package | Scope | Status |
|---|---|---|
| 2 | Snapshot lineage (migration), crisis and rule-effectiveness consumers, plan-first status, the canonical schema wired into the walled files (rule-set bump) | Built now, from `main` |
| 3 | Journey output narrowed | Built now, from `main` |
| 4 | One caregiver guidance surface on Overview; Talk target removed; caregiver outcome reports | After 1–3 merge |
| 5 | Shared metric definitions; assessment recommendation vs applied setting; therapist review channel | After 1–3 merge |
| 6 | End-to-end lifecycle tests; conformance documentation | After 1–3 merge |

- **Not merged:** none of these modules (outcome calibration, intervention rules, journey feedback, crisis, rule effectiveness, Progress, Visit Packet, Therapist Dashboard, adaptive explainability, pronunciation, RAG evidence feedback). Responsibilities are narrowed, not modules combined.

## Alternatives considered

- **One feedback engine.** Rejected: it would merge loops with different authority (safety, clinical, evidence, UI) into one point of failure.
- **Dashboard redesign first.** Rejected: it would present the same ambiguous data more attractively. The contracts come first.
