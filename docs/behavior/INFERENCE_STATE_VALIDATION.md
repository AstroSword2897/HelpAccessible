# Inference state validation (B5)

**Status:** intended behaviour, written before the code (2026-12-12). Stacked on `feat/toolkit-priority-canonical`
(`blm-ruleset-10`). ADR: [020-inference-state-validation.md](../adr/020-inference-state-validation.md).

## 1. Why this exists
B4 (`generateInferences`, `shared/behavior/inferenceEngine.ts`) turns patterns, metrics, the learner profile and
skill state into heuristic inferences (R1–R7). Until now nothing checked an inference against the learner's current
state before it was used. Today the gaps are:
- **Abstention drops inferences without a record.** When measurement quality abstains (cut-off ABC history), the
  pipeline sets `inferences = []`. Whatever B4 generated, and why it was dropped, disappears from the output.
- **A cut-off tablet history is read as "no Talk".** R1 reads Talk recovery. When only the tablet history is cut off,
  the pipeline warns (`TABLET_EVENTS_TRUNCATED`) but R1 still reads missing taps as absent communication.
- **Missing profile data can look like a finding.** R2 tags every antecedent `NEW_AVERSION_CANDIDATE` when the profile
  exists but `knownDifficultyContexts` is empty: an empty field becomes "novel trigger" evidence.
- **Skill-based inferences carry no freshness check.** R6 (prompt fading) and R7 (generalization) read skill state
  computed from session history. A streak that ended months ago still reads as current.
- **Nothing says which target an inference is about.** R6 and R7 name a skill only in free text.

## 2. Where it sits
```
Measurement quality → Pattern detection (B2) → Scoring (B3) → Inference (B4) → State validation (B5) → Recommendations (B6)
```
B5 is `validateInferenceAgainstState` in `shared/behavior/engine/inferenceValidation.ts`, called by
`runBehaviorPipeline` once per generated inference, before any consumer reads an inference.

**What B6 reads.** B6 (`evaluateInterventionRecommendations`) selects interventions from patterns only; it has never
read inferences. B5 therefore cannot suppress or add a pattern recommendation, and it does not try to.

**Who reads inferences.** Validation decides what each of these receives:
| Consumer | What it does with an inference |
|---|---|
| `computeClinicianReviewRequired` | a priority-0 inference sets `clinicianReviewRequired` |
| `buildHumanSummary` | the first priority-0 inference becomes "Clinical review suggested: …" |
| `analysis.inferences` (pipeline, `analyzeChild`, `/api/behavior/patterns` summary) | the inference list in API output |
| Learner Journey `evaluateProgressionGates` | any priority ≤ 1 inference blocks `GATE_BEHAVIOR_SAFE` (generalization) |
| Learner Journey `generatePersonalizedFeedback` | priority ≤ 1 inferences become safety next steps; all feed the window summary |

The journey never shows inferences to caregivers or therapists (`caregiverJourneyView`). The BLM is the only path to
caregiver recommendations, behind the safety gate (ADR-019).

**No other path.** `generateInferences` is called only by `runBehaviorPipeline` in production code. Every production
caller (`/api/behavior/recommendations`, the crisis input, `analyzeChild`, the Learner Journey, the patterns summary)
goes through `runBehaviorPipeline`. A test checks the call sites.

## 3. Statuses
| Status | Meaning |
|---|---|
| `consistent` | The rule's own criterion still holds on current data, and every input it relies on is present, current and of sufficient quality. |
| `uncertain` | Something it relies on is missing, incomplete, stale, cut off, of low stated confidence, or contradicted by a co-occurring pattern, so it can't be confirmed either way. |
| `contradicted` | Current authoritative data materially conflicts with it: the rule's criterion no longer holds, or the referenced skill target's current state rules it out. |

B5 does not diagnose, predict an outcome or choose treatment. It never changes an inference's priority, summary,
rationale or suggested actions.

## 4. What may go downstream
Each result has a `downstream` value:
| `downstream` | When | Effect |
|---|---|---|
| `actionable` | status `consistent` | Listed in `analysis.inferences`; every consumer above reads it as before. |
| `safety_hold_only` | a **safety-class** inference whose status is not `consistent` | Still listed in `analysis.inferences`, so clinician review, the generalization hold and the journey's safety step still fire. The summary line says the evidence is qualified and why. `requiresHumanReview: true`. |
| `withheld` | any other non-`consistent` inference, or any inference while measurement abstains | Not in `analysis.inferences`, so no consumer acts on it. Kept in `inferenceValidation` with its reasons. |

**Safety class:** R1, and any inference with priority 0 or 1, whatever rule produced it. A safety concern is never
dropped because its evidence is qualified or its confidence is low. Validation can add a human-review flag; it can
never remove a review requirement, lower a priority or raise one.

**Abstention keeps today's safeguard.** While measurement abstains (caregiver path only; crisis evaluation never
abstains), every generated inference is `withheld` with `MEASUREMENT_ABSTAINED`, as today, but it is now recorded with
its reasons instead of discarded. R1 cannot fire during abstention, because abstention empties the patterns it needs.

## 5. Authoritative state
| Source | Authoritative (current) | Historical or proposal (explains, never overrides) |
|---|---|---|
| Skill state (`computeSkillStateMap`, computed at `now` from all sessions) | `phase`, `masteryMet`, `promptDependencyLevel`, `accuracyLast5Sessions`, `consecutiveAccurateSessions`, `consecutivePartialSessions`, `generalizationTrialCount`, `allKnownSettings`, `lastSessionDate` | session logs; `proposedPhase` and `phaseIsProposal` (a proposal awaiting confirmation, ADR-004 instructional safety) |
| Learner profile | the fields as stored, with `updatedAt` | — |
| Behaviour (patterns, metrics) | everything computed for the analysis window `[windowStart, now]` | events before `windowStart`; baseline-period events (excluded from eligibility by measurement quality) |
| Measurement quality | `status`, `abstentionReasons`, `interventionObservationCount`; `loadMeta.eventsTruncated`, `loadMeta.abcEventsTruncated` | — |

**Missing is not evidence.** A missing profile, an empty profile field, an empty skill-state map, a `null` accuracy, a
`null` `recoveryStats`, or no tablet events never counts as support for a concern. It is reported in `missingEvidence`.
When the inference depends on it, the status is `uncertain`.

## 6. Rules
Every rule emits structured reason codes. The checks below use only existing thresholds and fields.

**All inferences**
- Input must parse as an inference (`inferenceSchema`) with a known `ruleId`; otherwise `uncertain`, reasons
  `MALFORMED_INFERENCE` or `UNKNOWN_RULE`, and `withheld` with `requiresHumanReview: true`.
- The producing rule's own `when` is re-evaluated against the current context. If it no longer holds:
  `contradicted`, `RULE_CRITERION_NOT_MET`. No threshold is copied or changed.
- Measurement abstained: `uncertain`, `MEASUREMENT_ABSTAINED` (and the abstention reasons).

**Behaviour-based (R1, R2, R4)**
- No intervention-period ABC observations in the window: `uncertain`, `NO_INTERVENTION_OBSERVATIONS`.
- Every pattern the rule requires must be in the current patterns (R1: `SEVERITY_RISING`, `LOW_RECOVERY_RATE`; R4:
  two `HIGH_CONTEXT_TAG_LOAD`). Absent: `contradicted`, `REQUIRED_PATTERN_ABSENT`.
- Conflicting patterns present at the same time (R1 with `SEVERITY_EASING`): `uncertain`, `CONFLICTING_PATTERN`.
- R2 needs at least three qualifying trigger loops (its own criterion). Evidence lists loop counts, never the free-text
  antecedent labels.

**Communication-based (R1 recovery, R3, R5)**
- Tablet history cut off (`eventsTruncated` without `abcEventsTruncated`): `uncertain`, `TABLET_EVENTS_TRUNCATED`.
  Missing taps are not absent communication.
- R1: `recoveryStats` missing: `uncertain`, `RECOVERY_MEASURE_MISSING`. `recoveryConfidence` "low": `uncertain`,
  `RECOVERY_CONFIDENCE_LOW`.
- R5 with `ENGAGEMENT_STEADY` present: `uncertain`, `CONFLICTING_PATTERN`.

**Profile-dependent**
- R2's `NEW_AVERSION_CANDIDATE` tag with an empty `knownDifficultyContexts`: `uncertain`, `PROFILE_FIELD_EMPTY`.
- R7 with an empty `availableSettings`: `uncertain`, `PROFILE_FIELD_EMPTY`.
- Profile missing, or incomplete by `isLearnerProfileComplete`: reported in `missingEvidence`
  (`PROFILE_MISSING`, `PROFILE_INCOMPLETE`). The status changes only for rules that rely on the profile for their
  claim (R7). R1's priority-0 escalation and R2's tags are noted, not used to confirm.
- `updatedAt` after the evaluation time: `uncertain`, `PROFILE_TIMESTAMP_INVALID`. No age threshold applies to the
  profile (section 9).

**Skill-based (R6, R7)**
- The inference must name its skill target (`skillTargetId`, added to R6 and R7 builds; no meaning or threshold
  changes). Missing: `uncertain`, `SKILL_TARGET_UNREFERENCED`. Target not in the current map: `uncertain`,
  `SKILL_STATE_MISSING`.
- **Freshness:** the target's `lastSessionDate` must fall inside the analysis window (`windowStart`), the same window
  that defines "current" for every behaviour measure. Older or `null`: `uncertain`, `SKILL_STATE_STALE`.
- R6 (prompt fading) on current state: `promptDependencyLevel` "independent", or `consecutivePartialSessions` below
  R6's own 5: `contradicted`, `SKILL_STATE_CONTRADICTS`. Current independent performance is never overridden by an
  older partial-prompt streak.
- R7 (generalization) on current state: `masteryMet` false, `generalizationTrialCount` 3 or more, or
  `allKnownSettings` false: `contradicted`, `SKILL_STATE_CONTRADICTS`. `phaseIsProposal` true: `uncertain`,
  `MASTERY_UNCONFIRMED` (mastery computed but not confirmed).

**Precedence:** any `contradicted` finding gives `contradicted`. Otherwise any `uncertain` finding gives `uncertain`.
Otherwise the result is `consistent`. Every finding is listed, not only the deciding one.

## 7. Output
`PipelineResult.inferenceValidation`, `analysis.inferenceValidation` and `engineTrace.inferenceValidation` carry one
result per generated inference, in generation order:
- **Identity:** `inferenceId` (`<ruleId>:<index>`), `ruleId`, `validatorVersion`.
- **Decision:** `status`, `reasonCodes`, `rationale` (plain sentences from the codes).
- **Evidence:** `supportingEvidence`, `conflictingEvidence` and `missingEvidence`. Each piece of evidence is a
  `{ kind, ref, value }` triple: pattern ids, metric names with numbers, skill target ids with field values, and
  profile field names with counts. It never holds free-text labels, notes or profile values.
- **Freshness:** `evaluatedAt`, `windowStart`, `windowEnd`, `skillLastSessionAt`, `profileUpdatedAt`.
- **Handling:** `requiresHumanReview`, `downstream`, `permittedDownstream`.

The human summary states when an urgent line rests on qualified evidence and how many inferences were withheld, by
reason. `caregiverJourneyView` strips `inferenceValidation` with the inference list.

**Not in the HTTP recommendations response.** `/api/behavior/recommendations?trace=1` returns `engineTrace` to any
reader of the child, caregivers included. Inferences never reach caregivers (P0-7, ADR-019), so
`pipelineResultToRecommendations` drops `engineTrace.inferenceValidation`, and the response schema omits it. The HTTP
contract is unchanged. The full results stay in the pipeline result for internal audit.

**Unchanged:** B6 selection and order (`blm-ruleset-10`), contraindications, cooldowns, pattern blocks, the safety
gate, `requiresHumanReview: true` and `applied: false` on recommendations, and the crisis path's no-abstention rule.
API fields are only added, never removed or renamed. The pipeline cache schema version is bumped, so cached results
without the new field are not served.

## 8. Governance
- **BLM wall:** `inferenceValidation.ts` and the pipeline changes are walled paths. An entry is added to
  `release/blm-wall-exceptions.json` for `blm-ruleset-10` with `approvedBy` empty (owner only).
- **Rule-set version:** unchanged at `blm-ruleset-10`. The fingerprint covers what selects a recommendation
  (pattern→intervention rules, toolkit priorities, feedback constants, thresholds). B5 changes none of these and B6's
  output is unchanged. The inference layer has never been in the fingerprint. B5 carries its own `validatorVersion`
  (`inference-validation-1`) in every result for audit.
- No ML, LLM or RAG output is an input (ADR-015, ADR-004 instructional safety). No logging of observations or profile
  values.

## 9. Known limitations (implemented vs not)
- **In-run contradictions are rare.** Within one pipeline run, inferences and state come from the same inputs, so
  `contradicted` mostly arises for skill-target checks and for inferences validated outside the run that produced them
  (e.g. persisted or cached). Most real outcomes are `consistent`, or `uncertain` from truncation, low recovery
  confidence, stale skill sessions or profile gaps.
- **No profile age threshold.** No requirement sets how old a profile may be. B5 reports `profileUpdatedAt` and does
  not judge staleness. A threshold needs a clinical decision.
- **Skill freshness uses the analysis window** (default 28 days). Whether a shorter or longer window suits prompt
  fading or generalization is a clinical question.
- **R3, R5, R6 and R7 are disabled by default.** R5–R7 run only with Phase 4b (complete profile). R3 is never enabled.
  B5 handles all seven; this change enables none.
- **Skill state reaches the pipeline only from the Learner Journey.** The caregiver-recommendation and crisis paths
  pass no skill state, so R6 and R7 never fire there.
- **Clinical review still required:** the safety-class definition, the conflict pairs, the use of `recoveryConfidence`,
  and the skill freshness window are engineering defaults. They are not clinically validated.

## 10. Responsibilities
| File | Owns | Does not own |
|---|---|---|
| `shared/behavior/engine/inferenceValidation.ts` (new) | Result schema, reason codes, per-rule requirements, `validateInferenceAgainstState`, `validateInferences`, summary lines | Generating inferences; recommendations; urgency |
| `shared/behavior/engine/pipeline.ts` | Calling B5 after B4; passing only permitted inferences on; summary and trace | Validation logic |
| `shared/behavior/engine/types.ts` | `inferenceValidation` on the result and trace schemas | — |
| `shared/behavior/engine/pipelineCacheEnvelope.ts` | Cache schema version bump | — |
| `shared/behavior/inferenceEngine.ts` | `skillTargetId` on R6/R7 inferences; exporting the rule lookup | Validation |
| `shared/behavior/analytics/types.ts` | `skillTargetId` on the inference schema; `inferenceValidation` on `AnalysisResult` | — |
| `shared/behavior/journey/caregiverView.ts` | Stripping `inferenceValidation` for caregivers | — |
| `server/behaviorPipelineCache.ts`, `shared/behavior/recommendations.ts` | Leaving `inferenceValidation` out of the recommendations response and its schema | — |

## 11. How we'll know it works
- Unit tests for each rule and status, covering the 14 required scenarios (task §8). They include a high-severity
  concern with low confidence staying in review, and current independent performance contradicting R6.
- Pipeline integration: every generated inference has exactly one validation, consumers receive only permitted ones,
  abstention records withheld inferences, and B6 output equals running B6 directly on the same patterns.
- Regression: golden-master caregiver surface unchanged; rule-set fingerprint unchanged; contracts regenerated.
- Mutation checks: making `uncertain` actionable, dropping safety holds, ignoring stale sessions, and letting missing
  tablet data confirm R1 must each fail a test.
