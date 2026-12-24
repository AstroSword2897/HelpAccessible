# ADR 020: Inference state validation (B5) before inferences are used

**Status:** Proposed (2026-12-12), for the owner's approval.
**Context:** `docs/behavior/INFERENCE_STATE_VALIDATION.md`. Heuristic inferences (B4, R1–R7) were consumed without
checking them against the learner's current state. Abstention discarded them without a record, a cut-off tablet
history could read as absent communication, and skill-based inferences had no freshness check.

## Decision
1. **A distinct, deterministic stage B5** (`shared/behavior/engine/inferenceValidation.ts`) validates every generated
   inference against current skill state, the learner profile, current patterns and metrics, measurement quality, and
   the evaluation time. It returns `consistent`, `uncertain` or `contradicted` with structured reason codes and
   evidence references.
2. **Only validated inferences reach consumers.** `runBehaviorPipeline` passes an inference on when it is
   `consistent`. A safety-class inference (R1, or priority 0–1) that is not consistent is passed on as a
   **safety hold only**: clinician review and the generalization hold still apply, with the qualification shown.
   Everything else is withheld and kept, with reasons, in `inferenceValidation`.
3. **Validation never raises or lowers urgency** and never removes a review requirement. It does not create, apply or
   escalate interventions. B6 reads patterns only and is unaffected.
4. **Rules come from existing criteria.** B5 re-evaluates each rule's own `when` and uses existing thresholds and the
   analysis window. It invents no universal freshness threshold.
5. **Versioning:** `RULESET_VERSION` is unchanged, because the recommendation-selecting configuration is unchanged.
   Results carry `validatorVersion`.

## Consequences
- Every inference decision is explainable: what was used, what conflicted, what was missing, and how fresh the data
  was.
- In one pipeline run, inference and state share inputs, so most outcomes are `consistent` or `uncertain`.
  `contradicted` matters for skill-target checks and for inferences validated outside the run that produced them.
- The safety-class definition, the conflict pairs, the use of `recoveryConfidence`, and the analysis window as skill
  freshness are engineering defaults that need clinical review.
- Rejected alternative: filtering inferences in each consumer. That scatters the policy, and a consumer could forget
  it.
