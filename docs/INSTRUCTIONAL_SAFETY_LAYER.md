# Instructional-safety layer

**Status:** Implemented (Phase 0+ shipped; registry **approved** Aug 2026).  
**Date:** 2026-08-16 (updated 2026-09-01)  
**Related:** [ADR 003](./adr/003-behavior-recommendations-derived.md) (recommendations are derived-only), [Behavioral learning](./BEHAVIORAL_LEARNING.md), [Adaptive UI notes](./ADAPTIVE_UI_NOTES.md) (inventory snapshot), [Data retention](./DATA_RETENTION.md).

This document is the implementation spec for a shared permission gate in front of adaptive UI and behavioral recommendations. Engines remain; they emit **candidates**. `evaluate()` / `commit()` decide eligibility.

Historical Phase 0 notes below describe the first shippable slice; treat **current code** (`shared/instructional-safety/`, `npm run check:instructional-all`) as authoritative when they disagree.

---

## What we are building

AuXel adapts **presentation** (AAC/UI) and offers **caregiver options**. It is not a teacher, not a diagnostician, and not an authority on a child’s inner state.

Today the adaptive and behavioral engines can **apply** what they recommend. After this work they can only **propose**. A shared function decides whether a proposal may run.

```text
any engine (rules now, ML later)
        → candidate
        → evaluate()
        → InstructionalSafetyDecision
        → commit()          if eligible and allowed to auto-apply
        → review queue      if eligible but a human must decide
        → log + fallback    if not eligible
```

**The invariant:** nothing—rules, heuristics, ML, or an LLM—changes learner-facing state just because it recommended something.

---

## Runtime in one pass

[`shared/instructional-safety/evaluate.ts`](shared/instructional-safety/evaluate.ts) is the only permission check. Flags, registry, evidence, consent, choice floor, Talk-must-stay, and the kill switch are **inputs** to `evaluate`. They are not separate apply paths.

```mermaid
flowchart LR
  gen[Engine] --> cand[Candidate]
  cand --> ev[evaluate]
  ev --> dec[Decision]
  dec --> yesApply[commit applied true]
  dec --> human[review queue]
  dec --> noApply[log applied false]
```

Three objects:

| Object | Meaning |
|--------|---------|
| **Candidate** | “I want to do `actionId`.” Produced by adaptive policies, behavioral interventions, later the Learn ladder, later ML. |
| **Decision** | “You may / may not. Here is why.” `evaluate` **always** sets `applied: false`. It never writes UI or DB. |
| **Commit** | The only function that may change the tablet UI or persist a row. Sets `applied: true` only when the decision allows it. |

Worked example (Phase 0, auto-landscape flag **off**):

1. Policy `default-focused-learning` wants `SELECT_LANDSCAPE FOCUSED_LEARNING`.
2. That is a candidate, not a landscape change.
3. `evaluate` returns `eligible: false`, `reason: "pilot_disabled"`, `fallbackAction: "keep_current_landscape"`.
4. `commit` logs the decision and **does not** change the landscape.

Same hour, overload policy wants `MINIMAL_OVERLOAD`:

1. Candidate `actionId: "safety-critical-overload"` (allowlisted in `evaluate`, not self-tagged).
2. `evaluate` returns `eligible: true`, `reason: "safety_critical_accommodation"` unless `INSTRUCTIONAL_SAFETY_CRITICAL_HALT` is on.
3. `commit` applies reduced UI, appends `instructional_decisions`, increments a metric. Talk stays available.

---

## Decision fields (what `evaluate` returns)

```ts
type InstructionalSafetyDecision = {
  actionId: string;
  strategyId: StrategyId | null;
  source: "adaptive_policy" | "behavior_intervention" | "instructional_ladder" | "learner_support" | "ml";
  eligible: boolean;            // may this proceed at all?
  applied: boolean;             // evaluate: always false. commit: true only if it actually ran.
  requiresHumanReview: boolean; // show/queue for a person; do not auto-run
  reviewState: ReviewState;
  evidenceTier: EvidenceTier;
  reason: SafetyReason;
  explanation: AdaptationExplanation; // closed templates from Phase 1
  fallbackAction?: string;
};
```

`eligible` vs `applied` vs `requiresHumanReview`:

- Caregiver rec on Overview: often `eligible: true`, `applied: false`, `requiresHumanReview: true` (shown, not done to the child).
- Overload landscape: `eligible: true`, then `commit` sets `applied: true`.
- Frozen instructional landscape: `eligible: false`, `applied: false`.
- Break/Stop: `eligible: true`, `reason: "learner_requested"` even if **either** halt flag is on.

`commit` may set `applied: true` only when `eligible` and `reason` is one of: `approved`, `safety_critical_accommodation`, `learner_requested`, or a Phase 3 review-queue row is approved. `safety_path_halted` never applies.

---

## `evaluate` order (first match wins)

Defined once here as `EVALUATE_STEPS` (exported tuple). A snapshot test asserts the tuple order. New steps append with a dedicated test that names the slot; do not silently reorder. Do not reimplement this list in `landscapes.ts` or `interventionRules.ts`.

`evaluate` is **pure and in-memory** (no DB/Redis). Budget: p99 **< 5ms** in a unit bench of 1k candidates (fail the bench if exceeded).

1. `source: "ml"` whose `mlTargetLabel` is not in `PERMITTED_INSTRUCTIONAL_ML_TARGET_CLASSES` (missing, banned or unknown) → reject (`banned_ml_target`). Deny by default. This step is first on purpose (AUX-90): when it was step 10, an ML candidate reusing a learner-support or safety-critical `actionId` was approved by an earlier step without its label ever being checked.
2. Learner Break/Stop/Help (`source: "learner_support"`) → allow (`learner_requested`). **Neither halt flag blocks this.** Never for `source: "ml"`.
3. Would hide Talk / `communicate` → reject (`communication_safety_violation`), fallback keep Talk.
4. Would set choices below caregiver `choiceLimitCap` → reject (`choice_limit_violation`), fallback the floor.
5. `INSTRUCTIONAL_SAFETY_CRITICAL_HALT` → reject **every** candidate whose `actionId` is a safety-critical (overload/sensory) id, whatever its source, ML included (`safety_path_halted`), fallback `ADAPTIVE_DEFAULT`. Learner requests still allowed. The halt asks "is this action safety-critical?", which is a separate question from step 8's "may this candidate take the allowlist shortcut?". Only deterministic rules may take the shortcut (AUX-90).
6. `INSTRUCTIONAL_PILOT_HALT` → reject non-allowlist, non-learner (`halt_active`).
7. Auto landscape/progression while flag off or child not opted in → reject (`pilot_disabled` or `learner_opt_out`).
8. `actionId` **in** `SAFETY_CRITICAL_ACTION_IDS` (hard-coded in [`evaluate.ts`](shared/instructional-safety/evaluate.ts), **not** a field on the candidate) → allow (`safety_critical_accommodation`) even if registry is `draft`. Never for `source: "ml"`; the choice-floor and display-only shortcuts are likewise not available to ML.
9. No `strategyId` → reject (`unmapped_strategy`). Allowlist ids are exempt.
10. Registry not approved / expired / insufficient → no auto-apply (`not_approved` / `expired` / `insufficient_evidence`). Caregiver **display** may still be eligible with `requiresHumanReview: true`.
11. Else registry approved and not expired → allow (`approved`). `emerging` always `requiresHumanReview: true`.

When applied decisions compete for the same target (landscape, choices, …), deterministic decisions resolve before ML ones (`filterEvaluationByDecisions` in [`gate.ts`](shared/instructional-safety/gate.ts)). An ML suggestion can only fill a target no rule claimed.

**ML is advisory-only.** `canAutoApply` in [`commit.ts`](shared/instructional-safety/commit.ts) applies a `source: "ml"` decision only after a reviewer approves it in the review queue (`reviewQueueApproved`), and only if it is eligible. This is enforced there, not in `evaluate`, because `canAutoApply` is the only place a decision becomes applied. It holds whatever `evaluate` returns or the registry says.

**Safety-critical allowlist (the only bypass of registry/draft).** Adding a bypass requires a PR that edits this frozen set in `evaluate.ts` plus a test. Candidates **must not** carry `safetyCritical: boolean`.

```ts
export const SAFETY_CRITICAL_ACTION_IDS = [
  "safety-critical-overload",
  "safety-high-sensory-load",
  "heuristic-minimal-overload",
] as const;
```

`support-slow-processing` is **not** on the list. In Phase 0 (registry `draft`) it does not auto-apply. Caregiver complexity already sets `choiceLimitCap`.

Phase 0 wiring (so this is not a side filter):

- [`evaluateCompiledPolicies`](shared/adaptive/policies.ts) emits **candidates**. [`server/adaptiveEngine.ts`](server/adaptiveEngine.ts) runs `evaluate` then `commit`.
- [`mapStateToLandscape`](shared/adaptive/landscapes.ts) must not assign `FOCUSED_LEARNING` / `STRUCTURED_AAC` / `CALM_REGULATION` except via a committed decision. `MINIMAL_OVERLOAD` only via allowlisted ids.
- [`evaluateInterventionRecommendations`](shared/behavior/interventionRules.ts) returns **decisions** with `applied: false`. Missing tablet taps is **not a candidate**.
- No public `filterPolicyActions` beside `evaluate`.
- **Structural write boundary:** the only production import of `insertInstructionalDecision` / landscape-apply side effects is [`commit.ts`](shared/instructional-safety/commit.ts). CI greps that import (lexical) **and** a test that `adaptiveEngine` / `policies` / `landscapes` / `interventionRules` do not import the storage insert. `commit` is the only function that may set `applied: true` and write `instructional_decisions`.

CI greps remain belt-and-suspenders, not the SoT. ADR: [`docs/adr/004-instructional-safety-decision.md`](docs/adr/004-instructional-safety-decision.md).

**Do not name the decision table `adaptation_events`.** Existing [`adaptive_events`](migrations/042_storage_indexes_and_retention.sql) is raw adaptive facts. The permission log is **`instructional_decisions`**. Never join them as if interchangeable. Decisions stay off the Redis outbox / `mlplatform.events_raw` until Phase 4 consent.

Crisis and SOS stay **outside** `evaluate`. Halt must not suppress `child_safety_signal`.

---

Later phases add inputs to `evaluate`. They do not add a second apply path.

---

## Phase 0 — ship the gate and stop the harm

**Branch:** `feat/instructional-safety-p0`  
**Goal:** No instructional or clinical-looking auto-apply from weak proxies; every remaining auto-apply is a committed `InstructionalSafetyDecision`.  
**Exit:** All tests in 0.12 green; `npm test` plus the new CI scripts pass; caregivers see disclosure copy; Talk cannot disappear; **every** `commit` with `applied: true` has an `instructional_decisions` row; safety-critical ids are only those in `SAFETY_CRITICAL_ACTION_IDS`; `INSTRUCTIONAL_SAFETY_CRITICAL_HALT` can disable overload/sensory apply without a code deploy.

Do not wait for the registry, ladder, or review-queue **UI**. Do ship the decision object, **append-only decision log**, both halt flags, containment, Break/Stop, docs, P0 metrics, and CI.

School/FERPA deployments are forbidden until legal review is recorded in [`docs/INSTRUCTIONAL_SAFETY_DATA.md`](docs/INSTRUCTIONAL_SAFETY_DATA.md) (named reviewer + date). Therapist read access is partially rolled out via `assertChildAccess` — not every child-scoped route allows therapists yet ([`docs/LEARN_AND_PLAY_PR8_KNOWN_LIMITATIONS.md`](docs/LEARN_AND_PLAY_PR8_KNOWN_LIMITATIONS.md)).

### 0.1 New package files

Create [`shared/instructional-safety/`](shared/instructional-safety/):

| File | Phase 0 contents |
|------|------------------|
| [`index.ts`](shared/instructional-safety/index.ts) | Re-exports |
| [`candidate.ts`](shared/instructional-safety/candidate.ts) | `instructionalSafetyCandidateSchema` |
| [`decision.ts`](shared/instructional-safety/decision.ts) | `instructionalSafetyDecisionSchema` + reason enum |
| [`evaluate.ts`](shared/instructional-safety/evaluate.ts) | `evaluate(candidate, ctx): InstructionalSafetyDecision` — `applied` always false |
| [`commit.ts`](shared/instructional-safety/commit.ts) | **Only** writer of `applied: true`, UI apply, and `insertInstructionalDecision` |
| [`context.ts`](shared/instructional-safety/context.ts) | `InstructionalSafetyContext`: flags, `choiceLimitCap`, `pilotOptIn` (default false), `allowedActions`, `forbiddenActions`, optional `mlTargetLabel` |
| [`strategyIds.ts`](shared/instructional-safety/strategyIds.ts) | Nine IDs; Phase 1 may add `sensory_reduction` |
| [`evidenceTiers.ts`](shared/instructional-safety/evidenceTiers.ts) | `strong \| moderate \| emerging \| insufficient \| deprecated` |
| [`learnerSupportActions.ts`](shared/instructional-safety/learnerSupportActions.ts) | `break_requested`, `stop_requested`, plus stubs for simpler/different/repeat/more_time/help (events optional until Phase 2) |
| [`strategyRegistry.ts`](shared/instructional-safety/strategyRegistry.ts) | Registry map; rows **`approved`** with dual reviewers (Aug 2026); CI fails draft strategies referenced by auto-apply paths |
| [`mlTargetLabels.ts`](shared/instructional-safety/mlTargetLabels.ts) | Banned + permitted lists |
| [`bannedExplanation.ts`](shared/instructional-safety/bannedExplanation.ts) | Regex test helper |
| [`instructionalDecisions.ts`](shared/instructional-safety/instructionalDecisions.ts) | Zod of the persisted decision; table `instructional_decisions` ships in **Phase 0** |
| [`safetyCriticalIds.ts`](shared/instructional-safety/safetyCriticalIds.ts) | Frozen `SAFETY_CRITICAL_ACTION_IDS`; imported only by `evaluate.ts` |
| [`compat/v1State.ts`](shared/instructional-safety/compat/v1State.ts) | **Only** file allowed to mention `cognitiveProcessingSpeed` |
| [`evaluate.test.ts`](shared/instructional-safety/evaluate.test.ts) | Cases in 0.14 |
| [`phase0.invariants.test.ts`](shared/instructional-safety/phase0.invariants.test.ts) | Landscape Talk contract |

`evaluate` `ctx` is built in [`server/adaptiveEngine.ts`](server/adaptiveEngine.ts) and the behavior recommendation path. Engines do not construct a fake `reviewState`.

### 0.2 Flags

Add [`server/storage/instructionalSafetyFlags.ts`](server/storage/instructionalSafetyFlags.ts) mirroring [`adaptiveStorageFlags.ts`](server/storage/adaptiveStorageFlags.ts) (`1`/`true`/`on` vs `0`/`false`/`off`).

| Env | Default | Blocks with reason |
|-----|---------|-------------------|
| `INSTRUCTIONAL_AUTO_LANDSCAPE` | off | `pilot_disabled` for FOCUSED_LEARNING, STRUCTURED_AAC, SET_SINGLE_FOCUS, SET_TRANSITION_GATING, and the **heuristic** CALM_REGULATION / STRUCTURED_AAC / FOCUSED_LEARNING branches in [`mapStateToLandscape`](shared/adaptive/landscapes.ts) |
| `INSTRUCTIONAL_AUTO_PROGRESSION` | off | `pilot_disabled` for writing `maintainedSince` when it was null |
| `INSTRUCTIONAL_PILOT_HALT` | off | `halt_active` for non-allowlist, non-learner candidates |
| `INSTRUCTIONAL_SAFETY_CRITICAL_HALT` | off | `safety_path_halted` for the three allowlisted ids only. **This is the incident stop for a bad MINIMAL_OVERLOAD / audio-down rule.** Ops: set env, restart/read flags, confirm landscapes fall back to `ADAPTIVE_DEFAULT`. Document in [`docs/runbooks/instructional-safety-critical-halt.md`](docs/runbooks/instructional-safety-critical-halt.md) **in Phase 0**. Does not require a code change to stop harm. |
| `LATENCY_UPDATES_COGNITION` | off | Unused after the vector rename; keep so old playbooks do not 500 |

Talk and `learner_support` are never flag-off. `MINIMAL_OVERLOAD` is **not** immortal: it is halt-able via `INSTRUCTIONAL_SAFETY_CRITICAL_HALT`. `support-slow-processing` is not allowlisted and does not auto-apply in Phase 0.

### 0.3 Adaptive engine wiring (the actual apply site)

Today [`getAdaptiveReadModel`](server/adaptiveEngine.ts) and `uiContractFromSnapshot` call `evaluateCompiledPolicies` then [`mapStateToLandscape`](shared/adaptive/landscapes.ts) then [`deriveUiContract`](shared/adaptive/uiContract.ts). That **is** apply.

Change:

1. Keep `evaluateCompiledPolicies` as a **candidate generator**. Add `toSafetyCandidates(evaluation): InstructionalSafetyCandidate[]` mapping each `resolvedActions` item to `{ source: "adaptive_policy", actionId: rule.id, payload: action }` — **no** `safetyCritical` field.
2. `evaluate` each candidate (allowlist is inside `evaluate`). `commit` eligible auto-allowed ones into a filtered `AdaptivePolicyEvaluation` (resolvedActions = committed only).
3. Pass **that** evaluation into `mapStateToLandscape` and `deriveUiContract`.
4. `mapStateToLandscape` heuristic branches (lines 110–132) are themselves candidates, not direct assignments:
   - Critical overload / sensory (lines 110–115) → `actionId: "heuristic-minimal-overload"` (must match allowlist) → allow unless safety-critical halt.
   - CALM_REGULATION (lines 116–119) hides Learn/Play. Treat as `stability-low-regulation` equivalent → `pilot_disabled` when auto-landscape off. Fallback `ADAPTIVE_DEFAULT` (Talk stays).
   - `selectedByPolicy` only if that SELECT_LANDSCAPE was committed.
   - communicationAccess STRUCTURED_AAC (lines 123–124) → candidate `default-structured-aac` → `pilot_disabled` when flag off.
   - FOCUSED_LEARNING (lines 125–128) → candidate `default-focused-learning` → `pilot_disabled` when flag off. Also retarget `cognitiveProcessingSpeed` to `presentationPacePreset` in 0.6.
5. Both halt flags are read in `ctx`, not in `landscapes.ts`.

Expected Phase 0 committed actions:

| Policy / heuristic | Result |
|--------------------|--------|
| `safety-critical-overload` / `heuristic-minimal-overload` | apply MINIMAL_OVERLOAD unless `INSTRUCTIONAL_SAFETY_CRITICAL_HALT` |
| `safety-high-sensory-load` | apply SET_SENSORY_INTENSITY audio low unless that halt |
| `support-slow-processing` | **reject** `not_approved` in Phase 0 (not allowlisted) |
| `stability-low-regulation` SET_SINGLE_FOCUS | reject `pilot_disabled` |
| `stability-low-transition-readiness` SET_TRANSITION_GATING | reject `pilot_disabled` |
| `support-high-executive-need` SET_MAX_SIMULTANEOUS_CHOICES | apply only if `>= choiceLimitCap`; else `choice_limit_violation` |
| `default-structured-aac` | reject `pilot_disabled` |
| `default-focused-learning` | reject `pilot_disabled` |
| CALM_REGULATION heuristic | reject `pilot_disabled` |

[`selectedChoiceLimit`](shared/adaptive/uiContract.ts): `Math.max(rawFromPolicyOrCap, state.supports.choiceLimitCap)` as a second belt.

### 0.3a Append-only `instructional_decisions` (Phase 0, not Phase 3)

Migration `043_instructional_decisions.sql`: table `instructional_decisions` (`id serial`, `child_id`, `decision jsonb` matching the Zod schema, `created_at timestamptz`). Index `(child_id, created_at desc)`. **No UPDATE/DELETE** in app code (append-only). FK cascade on child delete. Seed retention 365 days in `data_retention_policies` **now**.

[`commit.ts`](shared/instructional-safety/commit.ts) inserts **every** decision it handles, including `applied: false` rejects (so incidents can reconstruct “why we did not apply”). Dual-write Memory + DB like other storage. Not on Redis outbox.

Phase 3 adds `instructional_review_queue` and GET routes; it does **not** invent a second similarly named events table.

### 0.3b Phase 0 metrics (not waiting for Phase 4)

In [`server/observability/metrics.ts`](server/observability/metrics.ts): `instructional.decision_committed` (by `reason` + `applied`), `instructional.safety_critical_applied`, `instructional.safety_critical_halt_active`, `instructional.talk_invariant_reject`, `instructional.choice_floor_reject`. Alert when `safety_critical_applied` spikes or `talk_invariant_reject` > 0. Runbook exists in Phase 0 even if Grafana dashboards are later.

### 0.4 Behavioral recs wiring

[`evaluateInterventionRecommendations`](shared/behavior/interventionRules.ts): each mapped intervention becomes a candidate `source: "behavior_intervention"`. API still returns recs to the caregiver with `applied: false` and `requiresHumanReview: true` (Phase 0 stub registry is `draft`). Do **not** call tablet `commit` from this path. `INTERACTION_DATA_GAP` / `ENGAGEMENT_GAP` emit **no candidates**.

### 0.5 INTERACTION_DATA_GAP (zero recs)

Today: ABC ≥ 3 and `communicationTaps === 0` → `ENGAGEMENT_GAP` → `PRACTICE_COMMUNICATION_PHRASES`; [`ruleR3`](shared/behavior/inferenceEngine.ts) “Communication gap”; [`functionHypothesis.ts`](shared/behavior/journey/functionHypothesis.ts) `engagement_or_recovery_unknown`; [`evidenceMeta.ts`](shared/behavior/engine/evidenceMeta.ts) `mand_training`.

File-by-file:

1. [`patternTaxonomy.ts`](shared/behavior/patternTaxonomy.ts) — add `INTERACTION_DATA_GAP`; keep `ENGAGEMENT_GAP` one release. Category `data_quality` (add to category enum). Label: *Tablet and ABC logs do not overlap in this window*.
2. [`engagementGap.ts`](shared/behavior/engine/matchers/engagementGap.ts) — `patternId` and matcher `id` → `INTERACTION_DATA_GAP`. Title/summary: *Behavior logs and tablet taps do not overlap in this window. Check whether the learner used speech, paper, or another device.* Banned words: disengagement, noncompliance, motivation.
3. [`registry.ts`](shared/behavior/engine/matchers/registry.ts) — new id.
4. [`interventionRules.ts`](shared/behavior/interventionRules.ts) — `ENGAGEMENT_GAP: []`, `INTERACTION_DATA_GAP: []`.
5. [`inferenceEngine.ts`](shared/behavior/inferenceEngine.ts) — `ruleR3.enabled = false`.
6. [`functionHypothesis.ts`](shared/behavior/journey/functionHypothesis.ts) — remove both IDs from the engagement rule.
7. [`evidenceMeta.ts`](shared/behavior/engine/evidenceMeta.ts) — `data_quality_mismatch` / `insufficient`.
8. [`conflicts.ts`](shared/behavior/conflicts.ts) — pairs use `INTERACTION_DATA_GAP`; keep old-id pair if tests inject it.
9. [`patternDetection.ts`](shared/behavior/patternDetection.ts) — category map `data_quality`.
10. [`docs/behavior-evidence-map.md`](docs/behavior-evidence-map.md) — not an engagement practice.
11. [`scorePatterns.ts`](shared/behavior/engine/scorePatterns.ts) — cannot be `severity: "action"`.

Tests to rewrite: [`interventionRules.test.ts`](shared/behavior/interventionRules.test.ts) (lines 105, 162–174 currently expect `PRACTICE_COMMUNICATION_PHRASES`), [`analytics.test.ts`](shared/behavior/analytics.test.ts), [`matchers.unit.test.ts`](shared/behavior/engine/matchers/matchers.unit.test.ts), [`matchers.equivalence.test.ts`](shared/behavior/engine/matchers.equivalence.test.ts), [`journey.test.ts`](shared/behavior/journey/journey.test.ts) line 373, [`conflicts.test.ts`](shared/behavior/conflicts.test.ts), [`scorePatterns.test.ts`](shared/behavior/engine/scorePatterns.test.ts), [`outcomeCalibration.test.ts`](shared/behavior/engine/outcomeCalibration.test.ts). Assert `recommendations === []`.

### 0.6 Rename cognition vector

Do not leave `cognitiveProcessingSpeed` as a frozen alias.

- Field: `presentationPacePreset` — comment: caregiver/assessment complexity 1–3 mapped to UI pace; **not** ability, latency, or diagnosis.
- [`ADAPTIVE_STATE_SCHEMA_VERSION`](shared/adaptive/constants.ts) `1` → `2`.
- [`deriveAdaptiveStateFromBaseline`](shared/adaptive/model.ts) line 144: `presentationPacePreset: clampAdaptiveValue(complexitySource / 3)`.
- [`reduceAdaptiveState`](shared/adaptive/reducer.ts) `PROMPT_COMPLETED`: **delete** lines 59–60 (`speedBoost`). Keep sessionDemand / regulation / communication updates from `correct`. Do not map `correct === false` onto the pace field.
- **Play, same class of bug:** `GAME_COMPLETED` today writes `interactionTolerance` from `correct` ([`reducer.ts`](shared/adaptive/reducer.ts) line 73). **Delete that write in Phase 0.** Keep `GAME_STARTED` sessionDemand bump. Baseline `interactionTolerance` still comes from assessment play domain (`invertSupportScore(playScore)`). No `ADAPTIVE_POLICY_RULES` condition currently uses `interactionTolerance` (only the path getter exists) — CI must **fail a new policy** that reads `interactionTolerance` until a later phase explicitly allows it. `stabilityIndex` may still average the field; it will be more baseline-stable after the freeze.
- **One assessment number, two controls (documented, not silently split in P0):** `complexitySource` (`recommendedComplexity ?? complexityLevel`) still sets **both** `presentationPacePreset` (`/ 3`) and `choiceLimitCap` (`5 - complexitySource`). That is a **relabel plus write-freeze**, not a construct-validity split. Configuration / Explainability copy in Phase 0: *“The same complexity setting currently affects both layout pace and how many choices appear. Changing it moves both.”* Phase 2 may add independent `instructional_support` wait vs a caregiver-editable choice floor; until then the coupling is intentional and visible.
- [`compat/v1State.ts`](shared/instructional-safety/compat/v1State.ts): `{ cognitiveProcessingSpeed }` → `{ presentationPacePreset }` on snapshot load ([`snapshots.ts`](shared/adaptive/snapshots.ts) / DB read).
- Retarget [`policies.ts`](shared/adaptive/policies.ts) path enum, `support-slow-processing`, `default-focused-learning` explanations to `presentationPacePreset` (not “slow processing”).
- [`landscapes.ts`](shared/adaptive/landscapes.ts) line 127.
- [`computeAdaptiveMetrics`](shared/adaptive/model.ts): `cognitiveLoadScore` → `sessionLoadScore`; bump UI contract schema version if that metric is on the contract.
- Tests/fixtures: [`reducer.test.ts`](shared/adaptive/reducer.test.ts), [`replay.test.ts`](shared/adaptive/replay.test.ts), [`adaptiveRoutes.test.ts`](shared/adaptiveRoutes.test.ts), [`test/setup.ts`](test/setup.ts).
- CI: [`scripts/ci-no-cognitive-construct-names.sh`](scripts/ci-no-cognitive-construct-names.sh) — fail if old names appear outside `compat/v1State.ts`. Add `"check:no-cognitive-constructs"` next to `check:behavior-recs-sot`.

### 0.7 Learner Break / Stop

Schema: add `break_requested`, `stop_requested` to [`tabletEventTypeSchema`](shared/schema.ts) (~line 1045). Payload `{ source: z.enum(["talk","learn","play","routine"]) }` — no `isCorrect`.

Adaptive: add matching types to [`adaptiveEventTypeSchema`](shared/adaptive/events.ts) and the discriminated envelope. Reducer: do not decrement `communicationAccess` or `regulationStability`. Optional `sessionDemand = withDelta(..., -0.05)`.

Tablet: `onLearnerSupport` in [`ChildTablet.tsx`](client/src/pages/child/ChildTablet.tsx) enqueues tablet event + `emitAdaptiveEvent`. **Do not** call `submitPromptAnswer` (lines 490–518). Buttons:

- [`LearnModePanel.tsx`](client/src/pages/child/tablet/LearnModePanel.tsx) when `lessonActive`: Break, Stop. Stop ends the lesson without `isCorrect: false`.
- [`PlayModePanel.tsx`](client/src/pages/child/tablet/PlayModePanel.tsx) during a round.
- Talk chrome always mounted (not board-tile dependent).

These enter `evaluate` as `source: "learner_support"` → always `learner_requested` / eligible. No “Try again” toast.

### 0.8 Journey: no silent mastery stamp

[`computeSkillStateMap`](shared/behavior/journey/skillState.ts) lines 121–124: if `INSTRUCTIONAL_AUTO_PROGRESSION` is off, do not assign `maintainedSince` when it was null. Add `proposedPhase` (same `resolvePhase` result) and `phaseIsProposal: true` on the journey API JSON. No therapist write APIs in Phase 0.

### 0.9 Caregiver disclosure

[`client/src/lib/recommendationDisclosure.ts`](client/src/lib/recommendationDisclosure.ts):

> These are optional support ideas generated by transparent rules from this child’s ABC logs and tablet taps. They are not a diagnosis, not an assessment of ability, motivation, or engagement, and not a substitute for a teacher, BCBA, or clinician. Review with a professional before changing goals.

Render on [`Overview.tsx`](client/src/pages/dashboard/Overview.tsx) (replace “From ABC logs…”), [`WhyThisDrawer.tsx`](client/src/components/learn-and-play/WhyThisDrawer.tsx) **above** `aiText` (if `aiText`, prefix *Plain-language restatement — the rules, not the model, are the source.*), [`AbcLog.tsx`](client/src/pages/dashboard/AbcLog.tsx). Tests: Overview/WhyThis still find the rec UI; assert disclosure text present.

### 0.10 Docs

- [`docs/adr/004-instructional-safety-decision.md`](docs/adr/004-instructional-safety-decision.md) — candidates vs authority; ML must enter as `source: "ml"`.
- [`docs/INSTRUCTIONAL_SAFETY_DATA.md`](docs/INSTRUCTIONAL_SAFETY_DATA.md) — `instructional_decisions` are child educational/behavioral records; `assertOwnsChild`; no cross-child reads; FERPA/COPPA/state-privacy. **Bold line:** *School and other FERPA-covered deployments are not authorized until a named legal review (person + date) is recorded in this file.* That is a Phase 0 product gate, not a Phase 4 footnote.
- Extend [`docs/DATA_RETENTION.md`](docs/DATA_RETENTION.md) and seed `data_retention_policies` for **`instructional_decisions` (365)** now. Seed `instructional_review_queue` (365 after `decided_at`; open rows never) even if that table waits for Phase 3.
- [`docs/runbooks/instructional-safety-critical-halt.md`](docs/runbooks/instructional-safety-critical-halt.md) — how to flip `INSTRUCTIONAL_SAFETY_CRITICAL_HALT`, expected fallback landscape, who to page. **Do not** wait for Phase 4.
- [`docs/INSTRUCTIONAL_SAFETY_REGISTRY.md`](docs/INSTRUCTIONAL_SAFETY_REGISTRY.md) — empty reviewer roster is OK in Phase 0 because nothing is `approved`.

### 0.11 CI scripts (Phase 0)

| Script | Fail if |
|--------|---------|
| [`scripts/ci-instructional-decision-boundary.sh`](scripts/ci-instructional-decision-boundary.sh) | Production files other than `commit.ts` import `insertInstructionalDecision` **or** call `mapStateToLandscape` / `deriveUiContract` with unfiltered policy actions (allowlist: commit, evaluate tests, adaptiveEngine after commit) |
| [`scripts/ci-no-cognitive-construct-names.sh`](scripts/ci-no-cognitive-construct-names.sh) | `cognitiveProcessingSpeed` / `cognitiveLoadScore` outside compat + allowlist |
| [`scripts/ci-ml-target-labels.sh`](scripts/ci-ml-target-labels.sh) | Production code producing ML candidates: any `source: "ml"` construction (any quoting or spacing), and any `"ml"` string literal outside the gate files (`candidate.ts`, `evaluate.ts`, `gate.ts`, `commit.ts`, `registerInstructionalSafetyRoutes.ts`), which catches indirection through a variable. Self-tested by [`ci-ml-target-labels.test.sh`](scripts/ci-ml-target-labels.test.sh) |
| [`scripts/ci-no-adaptation-events-name.sh`](scripts/ci-no-adaptation-events-name.sh) | any new identifier `adaptation_events` (the confusing name is banned) |
| [`scripts/ci-instructional-all.sh`](scripts/ci-instructional-all.sh) | any of the above, plus strategies, interaction-tolerance policies, and engine inventory drift |

Wire into [`package.json`](package.json) beside `check:behavior-recs-sot`. Run the full set locally with `npm run check:instructional-all` ([`scripts/ci-instructional-all.sh`](scripts/ci-instructional-all.sh)).

**GitHub:** job `instructional-safety` in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs that aggregator on every PR. After merge, a repo admin must mark **instructional-safety** as a **required** check on `main` (branch protection). YAML cannot set that flag.

### 0.12 Tests that define done

[`evaluate.test.ts`](shared/instructional-safety/evaluate.test.ts) + [`phase0.invariants.test.ts`](shared/instructional-safety/phase0.invariants.test.ts) + [`server/adaptiveEngine.test.ts`](server/adaptiveEngine.test.ts):

1. Every `ADAPTIVE_LANDSCAPES` key: `communicate` allowed, never forbidden; `deriveUiContract` `communicationAlwaysAvailable === true`.
2. Candidate that would hide Talk → `communication_safety_violation`.
3. Choice max=1 vs cap=4 → `choice_limit_violation`, fallback 4.
4. `INSTRUCTIONAL_PILOT_HALT` on: FOCUSED_LEARNING → `halt_active`; `break_requested` still eligible. `INSTRUCTIONAL_SAFETY_CRITICAL_HALT` on: MINIMAL_OVERLOAD → `safety_path_halted`; Break still eligible.
5. Auto-landscape off: FOCUSED_LEARNING, STRUCTURED_AAC, SET_SINGLE_FOCUS, CALM_REGULATION heuristic → `pilot_disabled`; allowlisted MINIMAL_OVERLOAD → `safety_critical_accommodation` unless safety-critical halt.
6. `INTERACTION_DATA_GAP` → zero rec candidates.
7. Slow vs fast `PROMPT_COMPLETED` does not change `presentationPacePreset`. `GAME_COMPLETED` correct vs incorrect does not change `interactionTolerance`.
8. `commit` on `eligible: false` does not change landscape **and** still inserts `instructional_decisions` with `applied: false`.
9. Candidate `{ safetyCritical: true }` (if the field is even parseable) **cannot** bypass: only `actionId` in `SAFETY_CRITICAL_ACTION_IDS` can. A spoofed `actionId: "default-focused-learning"` with any extra field still `pilot_disabled`.
10. `source: "ml"` + target `engagement` → `banned_ml_target`.
11. `bannedExplanation` rejects `noncompliance` and `cognitiveProcessingSpeed`.
12. Overload still allows Talk: `applyAdaptiveEvent` writes `instructional_decisions` and `visibleModes` includes `"communicate"` ([`adaptiveEngine.test.ts`](server/adaptiveEngine.test.ts)); tablet Talk tab + AAC tiles remain and Learn/Play tabs are gone ([`ChildTablet.functional.test.tsx`](client/src/pages/child/ChildTablet.functional.test.tsx)).
13. v1 snapshot `{ cognitiveProcessingSpeed: 0.5 }` loads as `{ presentationPacePreset: 0.5 }`.
14. `EVALUATE_STEPS` snapshot test; `evaluate` bench < 5ms p99.
15. `policies.ts` / `landscapes.ts` / `interventionRules.ts` do not import `insertInstructionalDecision`.

### 0.13 Phase 0 do-not list

No review-queue **UI**; no `approved` registry rows; no identifier named `adaptation_events`; no ML jobs; no mixing with `feat/lap-*` or `feat/auth-*`; no six-core bar (Break/Stop events only); no school deploy without legal line in DATA doc; no widening therapist 403; no using `complexityLevel` as intelligence; no self-declared `safetyCritical` on candidates.

---

## Phase 1 — evidence registry and inventory

**Branch:** `feat/instructional-safety-p1`  
**Blocked on:** Phase 0 CI green.  
**Goal:** every auto-apply and caregiver rec cites a registry row `evaluate` actually reads.  
**Exit:** generated inventory matches git; CI fails unmapped/expired/`approved`-without-quorum; empty roster still forbids `approved`.

### 1.1 Generated inventory

[`scripts/generate-engine-behavior-inventory.ts`](scripts/generate-engine-behavior-inventory.ts) writes [`docs/engine-behavior-inventory.md`](docs/engine-behavior-inventory.md) (header: generated; do not edit by hand) from:

- `ADAPTIVE_POLICY_RULES` (id, conditions, action.type, explanation, reversible)
- `PATTERN_INTERVENTION_MAP` (patternId, interventionId, cooldown, blockedWhenPatterns)
- Reducer `switch` cases — **manual table in the generator**; CI fails if [`reducer.ts`](shared/adaptive/reducer.ts) has a `case` not listed
- Inference rule ids

Columns: trigger, action, intended benefit, evidenceTier, risks, requiresHumanReview, owner.

`npm run inventory:engine-behavior` + `check:engine-inventory` (diff like `contracts:check`).

### 1.2 Registry row shape and quorum

Fill [`strategyRegistry.ts`](shared/instructional-safety/strategyRegistry.ts): `strategyId`, `evidenceTier`, `sourceIds`, `requiresHumanReview`, `isExperimental`, `reviewState`, `owner`, `clinicalReviewer`, `productReviewer`, `approvedAt`, `reviewDueAt`, `approvalNotes` (no child data).

- New rows start `draft`. PR may set `under_review`.
- `approved` requires two **distinct** names; clinical string includes credential (BCBA, SLP, special educator, licensed teacher); `productReviewer !== clinicalReviewer`; `approvedAt` and `reviewDueAt` required.
- Cadence: +180 days `strong`/`moderate`; +90 days `emerging`. CI treats past `reviewDueAt` as expired even if JSON says `approved`.
- `emerging` / `insufficient` ⇒ `requiresHumanReview: true`. `insufficient` never auto-applies.
- Roster file [`docs/INSTRUCTIONAL_SAFETY_REGISTRY.md`](docs/INSTRUCTIONAL_SAFETY_REGISTRY.md) is the **verification** mechanism in v1 (no license-board API). `clinicalReviewer` must be an exact roster line (`Name — credential`). CI fails `approved` if the name is not on the roster. Self-attested credentials outside the roster are invalid.
- **Revoke / version:** do not edit an `approved` row in place to “fix” a bad approval. Add `registryVersion` (integer, bump on revoke). Set `reviewState: "rejected"` or `"deprecated"` on the new version; `evaluate` uses the highest version. Git history is the audit of who approved. Empty roster ⇒ CI fails any `approved` row.
- `evaluate` looks up the row; ignores caller-supplied `reviewState`.

Replace `_Pending BCBA_` in [`docs/behavior-evidence-map.md`](docs/behavior-evidence-map.md) with `reviewState`.

### 1.3 Locked strategy maps

Adaptive (add `sensory_reduction` to `strategyIds.ts` rather than overloading `break_offer`):

- `safety-critical-overload` / `heuristic-minimal-overload` / `safety-high-sensory-load` / `support-slow-processing` → `sensory_reduction`
- Frozen instructional policies stay mapped but `evaluate` still returns `pilot_disabled` until Phase 4 opt-in

Behavioral ([`interventionCatalog.ts`](shared/behavior/interventionCatalog.ts) — every id must appear):

- `PRE_TRANSITION_VISUAL_SCHEDULE` → `visual_schedule`
- `START_SHORT_LEARN_LESSON` → `task_analysis`
- `ENABLE_REGULATION_MODE` / `PREPARE_QUIET_SPACE` → `break_offer`
- `PAIR_ESCAPE_LOOP_WITH_REQUESTING` → `choice_making`
- `REDUCE_TABLET_COMPLEXITY` → `sensory_reduction`
- `PRACTICE_COMMUNICATION_PHRASES` → `visual_prompt` (display only; `requiresHumanReview: true` until approved)
- `LOG_ABC_WITH_CONTEXT_TAGS` → no instructional strategy; caregiver logging aid; `evaluate` `eligible: true` for **display only**, `applied` never, `strategyId` null with a dedicated `actionId` exempt from `unmapped_strategy` (document in registry as `non_instructional_caregiver_task`)
- `REVIEW_SENSORY_ENVIRONMENT` → `sensory_reduction` (display)
- `CELEBRATE_STEADY_COMMUNICATION` → `mastered_content_review` (display)
- `INTERACTION_DATA_GAP` → **no candidate**

### 1.4 Closed explanations

`explanation` on the decision becomes `z.enum` of templates (examples: *Lowered sound because sensory load was high.*; *This is an optional support idea from ABC and tablet logs.*; *Tablet and ABC logs do not overlap.*). `commit` rejects free text. `bannedExplanation` still runs.

### 1.5 CI

[`scripts/ci-instructional-strategies.sh`](scripts/ci-instructional-strategies.sh): unmapped policy/intervention; `approved` missing dual reviewers or identical names or missing/past `reviewDueAt`; `insufficient` with `requiresHumanReview: false`; `source: "ml"` still forbidden in production commit paths.

### 1.6 Phase 1 tests

Registry lookup: draft intervention rec has `requiresHumanReview: true`, `reason: "not_approved"`, `applied: false`. Expired `approved` behaves as `expired`. Safety-critical still applies with draft `sensory_reduction`. Generator drift test.

---

## Phase 2 — Learn ladder (candidates, not auto-prompts)

**Branch:** `feat/instructional-safety-p2`  
**Blocked on:** Phase 1 inventory + registry CI.  
**Goal:** instructional prompting is a skippable ladder through `evaluate`; never auto-increase intensity.  
**Exit:** Learn lesson flow uses profile wait/max-prompts; each step is a decision; Break/Stop still `learner_requested`.

### 2.1 Profile JSONB

Migration `044_instructional_support.sql`: additive `child_profiles.instructional_support jsonb` (default object). Zod in shared:

```ts
{
  waitTimeMsBeforePrompt: number; // default 5000
  maxPromptsPerItem: number;      // default 2
  promptModalities: Array<"visual" | "text" | "verbal" | "model" | "gesture">;
  workedExamplesAllowed: boolean;
  promptFadeTarget: "independent" | "gesture" | "partial";
  promptsToAvoid: string[];
}
```

Not labeled as autism level or DSM. PATCH via existing child-profile update + [`assertOwnsChild`](server/security/authMiddleware.ts). UI subsection on [`Configuration.tsx`](client/src/pages/dashboard/Configuration.tsx): “Learning supports” with the fields above, plus the Phase 0 sentence that complexity currently also drives choice count. Phase 2 may add an independent choice-floor control so pace and choice are not one knob. Retention: lives on the child row.

### 2.2 Ladder state machine

Only [`LearnModePanel.tsx`](client/src/pages/child/tablet/LearnModePanel.tsx) + [`ChildTablet.tsx`](client/src/pages/child/ChildTablet.tsx). No new activity engine.

States, each a candidate `source: "instructional_ladder"`:

`wait` → `offer_hint` → `show_worked_example` → `independent_retry` → `reduce_complexity` → `learner_choice`

- Timer = `waitTimeMsBeforePrompt`. No hint UI until it fires **or** the learner taps Help (`help_requested` → `learner_support`).
- Skip on any step → `commit` with `applied: false`, `outcome` conceptually declined (store on decision payload).
- Skip `show_worked_example` if `workedExamplesAllowed === false` or modality not in profile.
- Stop offering when prompt count hits `maxPromptsPerItem` → jump to `learner_choice`.
- `learner_choice` buttons: Break, different activity, simpler, Stop — existing support events.
- Never increment prompt intensity above profile. Never `SET_MAX_SIMULTANEOUS_CHOICES` below floor.

### 2.3 Optional latency candidate

Compare this child’s median `prompt_answered.responseTimeMs` (last N trials from tablet events / session logs) to the current trial. If slower than median by a documented threshold, emit **one** candidate whose payload is only: `extend_wait_time` | `offer_simplify` | `offer_break` | `record_for_caregiver_review`. Must not write `presentationPacePreset` or `SELECT_LANDSCAPE`.

### 2.4 Tests

Ladder skip does not call `submitPromptAnswer` with `isCorrect: false`. Max prompts respected. Worked example hidden when disallowed. Latency candidate never included in `banned_ml_target` path (it is not ML). Configuration round-trip JSONB.

---

## Phase 3 — persist decisions and human review

**Branch:** `feat/instructional-safety-p3`  
**Blocked on:** Phase 0 `instructional_decisions` table + F.1 docs; Phase 2 ladder optional but review queue is required before Phase 4 auto-landscape.  
**Goal:** caregivers can act on stored decisions; goal changes cannot write without a queue row. The decision **log already exists** from Phase 0.  
**Exit:** 403 on other-child access; Explainability reads `instructional_decisions`; `proposeTransition` never writes `skill_targets`.

### 3.1 `proposeTransition`

[`shared/instructional-safety/masteryPolicy.ts`](shared/instructional-safety/masteryPolicy.ts):

Display: `practicing` | `approaching_mastery` | `demonstrated_in_this_context` | `generalized`.

Map: `acquisition` → practicing; `fluency` → approaching_mastery; `mastery` → demonstrated_in_this_context; `generalization`/`maintenance` → `generalized` only if `generalizationTrialCount >= 2` **and** a review row is approved; else stay demonstrated_in_this_context.

[`server/journeyEngine.ts`](server/journeyEngine.ts) returns `displayStatus`, `proposedPhase`, `phaseIsProposal`. Emitting a goal change is a candidate `requiresHumanReview: true`, not a write.

### 3.2 Tables

Migration `045_instructional_review_queue.sql` — **only** the queue. Do **not** create `adaptation_events`.

**`instructional_review_queue`:** `child_id`, `kind` (`goal_change` | `low_independence` | `safety_disclosure` | `emerging_strategy` | `accommodation_ineffective` | `functional_support_plan` | `play_comm_pattern` | `vocabulary`), `payload jsonb`, `status` (`open` | `approved` | `edited` | `declined` | `contact_professional`), `decided_by`, `decided_at`. Open rows: retention `wouldDelete: false`.

`commit` already writes `instructional_decisions` since Phase 0. Child-profile delete cascades both tables.

### 3.3 Routes and authz

[`server/routes/registerInstructionalSafetyRoutes.ts`](server/routes/registerInstructionalSafetyRoutes.ts):

- `GET /api/instructional/decisions?childId=` (not `adaptation-events`)
- `GET /api/instructional/review-queue?childId=`
- `POST /api/instructional/review-queue/:id/decide` body `{ status, note? }` — `decided_by = sessionUser.id`

All: session + [`assertOwnsChild`](server/security/authMiddleware.ts). Linked therapist: [`assertTherapistAccessToChild`](server/security/authMiddleware.ts) only; **do not widen the [known 403 gap](docs/LEARN_AND_PLAY_PR8_KNOWN_LIMITATIONS.md)** — still unfixed. Tests: owner 200; other caregiver 403; missing child 404 not 500; no list-all-children route.

### 3.4 Dashboard

- [`AdaptiveExplainability.tsx`](client/src/pages/dashboard/AdaptiveExplainability.tsx): last N events as “Why this changed” using template `explanation`, `strategyId`, `evidenceTier`, `applied`, `reason`. Not a raw-vector-first sentence.
- Overview or new card: review queue with approve / edit / decline / contact professional.
- Journey widget: four display statuses, independent % (`promptLevel === independent && responseCorrect`), prompt-rate, session count, novel setting/person counts, incorrect trials as counterexamples.

### 3.5 Tests

Persist reject (`applied: false`) for `pilot_disabled`. Approve queue row then `commit` may set `applied: true` for that goal candidate only. Decline leaves skill target unchanged. Disclosure copy still present.

---

## Phase 4 — consented pilot (auto still behind `evaluate`)

**Branch:** `feat/instructional-safety-p4`  
**Blocked on:** Phase 3 persistence + authz tests; Phase 1 roster non-empty if any strategy will be auto-applied.  
**Goal:** a named, consented cohort may receive auto-landscape candidates **through the same gate**, with a live kill switch.  
**Exit:** halt runbook executed in staging; metrics exist; retain/revise table template filled at end; no ML jobs.

### 4.1 Consent vs disclosure

F.3 disclosure stays for **all** caregivers. Pilot adds cohort consent in [`docs/INSTRUCTIONAL_SAFETY_PILOT.md`](docs/INSTRUCTIONAL_SAFETY_PILOT.md): parental/caregiver consent; school FERPA notice; **separate checkbox** for any future secondary ML use (default off). No hidden A/B.

### 4.2 Per-child opt-in + halt

`child_profiles.instructional_pilot_opt_in` boolean default false (migration `046_instructional_pilot_opt_in.sql`). `evaluate` `ctx.pilotOptIn`. Auto-landscape/progression candidates: eligible only if opt-in **and** `INSTRUCTIONAL_AUTO_*` on **and** both halt flags off; else `learner_opt_out` or `pilot_disabled` or `halt_active` or `safety_path_halted`.

`INSTRUCTIONAL_PILOT_HALT=on` rejects instructional auto. `INSTRUCTIONAL_SAFETY_CRITICAL_HALT=on` rejects allowlisted overload/sensory (runbook shipped in Phase 0). Page registry `owner`. Also [`docs/runbooks/instructional-pilot-halt.md`](docs/runbooks/instructional-pilot-halt.md) for the cohort flag.

### 4.3 Live monitoring (during, not after)

Phase 0 already ships `instructional.safety_critical_applied`, Talk/choice rejects, and `decision_committed`. Phase 4 adds `instructional.review_open`, `instructional.pilot_halt_active`, `instructional.adverse_landscape_flip`, and a staging drill of both halt flags.

Halt immediately if:

- `break_requested` / `stop_requested` followed by `PROMPT_COMPLETED` `correct: false` on the same item
- Talk missing from `visibleModes`
- `maxSimultaneousChoices < choiceLimitCap`
- Review-queue `declined` rate above the pre-registered threshold in the pilot doc
- Unexpected spike in `safety_critical_applied` (use `INSTRUCTIONAL_SAFETY_CRITICAL_HALT`, not a code revert as the first response)

### 4.4 Pre-registered outcomes

Independent accuracy; prompt rate and fade; break/stop counts; generalization probes; caregiver confidence Likert; adverse adaptations; session end without coerced `prompt_completed`. Compare opted-in vs historical auto-on **observationally**. End table: `strategyId → retain | revise | restrict | retire` signed by `clinicalReviewer` + `productReviewer`.

### 4.5 ML still not authority

Until that table exists: no `mlplatform` jobs, no training on `instructional_decisions` or `adaptive_events`.

After the table: an ML component may only emit `InstructionalSafetyCandidate` `{ source: "ml", mlTargetLabel }` where `mlTargetLabel` is in `PERMITTED_INSTRUCTIONAL_ML_TARGET_CLASSES` and not in `BANNED_INSTRUCTIONAL_ML_TARGETS`. `evaluate` remains mandatory. Banned inner-state labels are ineligible **forever**. Eventual ML registry fields: `targetLabel`, `targetClass`, `falsifiableMetric`, `datasetConsent`. Review question: *What is the model trained to predict?* AAC/TTS models must not call instructional `commit`. No LLM as `commit` authority.

### 4.6 Phase 4 tests

Opt-in child + flags on + halt off → FOCUSED_LEARNING candidate can be `approved` **if** registry row is approved; same child with halt on → `halt_active`. Opt-out sibling → `learner_opt_out`. Break still eligible under halt. Metric names exist (unit-level). Staging checklist in the runbook, not only the wash-up meeting.

---

## Authority cheat sheet

| Decision | Who |
|----------|-----|
| May this strategy exist as `approved` in git? | Two rostered humans in the registry row + CI |
| May a new action skip the registry (safety-critical)? | Only a PR that edits `SAFETY_CRITICAL_ACTION_IDS` in `evaluate.ts` |
| If MINIMAL_OVERLOAD itself is wrong, who stops it? | Ops: `INSTRUCTIONAL_SAFETY_CRITICAL_HALT` (Phase 0 runbook), then a code fix |
| May this child’s goal change? | Caregiver or linked professional on the review queue |
| May the tablet hide Talk or drop choices below the floor? | Nobody |
| May the child stop or take a break? | The child; neither halt flag overrides |
| May a model infer “engagement” and drive instruction? | Nobody |
| May we deploy to a school before legal review is dated in DATA.md? | Nobody |

---

## Out of scope

Full six-core bar; Learn & Play mock rewire; auth extraction; LLM/`mlplatform` as apply authority; `behavior_recommendations` table (ADR 003); auto prompt-intensity up; DSM-as-UI.

Branches: `feat/instructional-safety-p0` … `p4`. Do not mix with `feat/lap-*` or `feat/auth-*`.
