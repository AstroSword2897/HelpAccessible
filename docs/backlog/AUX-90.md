# AUX-90: Build advisory contextual-bandit preference model

Jira: Task · High · In Progress · labels: crisis-safety, ml, personalization, phase-5.
Repository baseline: `main` @ `876acb4`.

- **Description:** "Introduce a contextual-bandit model that proposes a landscape transition. The existing deterministic policy/reducer chain remains the final authority and can override or ignore the model's suggestion. The model must never be able to bypass a safety override."
- **Acceptance criteria (Jira comment):** "Model's suggestions are logged and advisory-only for at least one full release cycle; a code review confirms no path exists for the model to override a safety invariant."

## Acceptance criteria vs. the repository

| Criterion | Evidence | Status | Action |
|---|---|---|---|
| Model proposes a landscape transition | No model exists. The permitted ML target classes (`shared/instructional-safety/mlTargetLabels.ts`) are `observable_independent_accuracy`, `observable_prompt_level` and `observable_self_latency_change`. None of them is a "landscape transition" or a "preference". ADR-004 (`docs/adr/004-instructional-safety-decision.md`) keeps auto-landscape off until a consented pilot plus registry approval. | **Contradicted** (safety policy) | Decision DR-05 |
| Deterministic chain is the final authority | `applyAdaptiveEvent` → reducer → `evaluateCompiledPolicies` → `resolveGatedAdaptiveView` → `evaluate()` → `canAutoApply`. But see the gate defects below. | Partially satisfied | Fixed in this PR |
| The model can never bypass a safety override | **Before this PR:** (1) `isPermittedInstructionalMlTargetClass` was never called, so the gate was deny-list only and any label not on the banned list passed. (2) The learner-support and safety-critical allowlist branches returned `eligible: true` before the ML check. Their reasons (`learner_requested`, `safety_critical_accommodation`) are auto-applied by `canAutoApply`, so an ML candidate reusing a break/stop or safety actionId would have been applied with no label check and no review. (3) `filterEvaluationByDecisions` gives a target key (e.g. `landscape`) to whichever applied decision comes first, so the candidate order decided whether ML could win over a deterministic rule. These were latent: no code produces ML candidates today, and the public route rejects them. | Unsatisfied (latent) | Fixed in this PR |
| Suggestions logged | `commit()` persists every decision, rejects included, to `instructional_decisions` (migration 043). No model emits suggestions yet. | Blocked (no model) | After DR-05 |
| Advisory-only for ≥1 release cycle | **Before this PR** ML was advisory-only only by accident: all 10 registry strategies are `emerging` with `requiresHumanReview: true`. A row promoted to no-review would have let an approved ML suggestion auto-apply, including a landscape payload whose actionId is not in `AUTO_LANDSCAPE_ACTION_IDS` (that check keys on actionId). | Enforced structurally (this PR); the release-cycle duration needs an environment | Fixed in this PR |
| "A code review confirms no path exists…" | Today a reviewer would have found paths (2) and (3) | Unsatisfied | This PR, plus the AUX-120 checklist item |

## Changes in this PR (no current behavior change: nothing produces `source: "ml"` today)
1. **`shared/instructional-safety/evaluate.ts`**
   - An ML candidate must carry a label on the permitted list (deny by default). A missing, banned or unknown label is rejected as `banned_ml_target`.
   - This check is now the **first** step.
   - ML candidates never take the learner-support, safety-critical allowlist, choice-floor or display-only shortcuts. They go through the halt flags, auto-landscape pilot/opt-in and registry approval like any other instructional change.
2. **`shared/instructional-safety/gate.ts`:** `filterEvaluationByDecisions` resolves deterministic decisions before ML ones. An ML decision can only fill a target key no deterministic decision claimed, whatever order candidates arrive in.
3. **`scripts/ci-ml-target-labels.sh`:** also scans `client/` and `shared/instructional-safety/` (excluding tests and the label registry) for production code emitting `source: "ml"`.
4. **`docs/INSTRUCTIONAL_SAFETY_LAYER.md`:** the documented `evaluate` order is updated to match. Moving the step to first was deliberate, not a silent reorder.
5. **`shared/instructional-safety/commit.ts`:** `canAutoApply` applies a `source: "ml"` decision only when a reviewer approved it in the review queue and it is eligible. `canAutoApply` is the only place an instructional decision becomes applied (`gate.ts` and `commit()` both call it), so advisory-only holds whatever `evaluate()` returns or the registry says.
6. **Safety-critical halt applies to ML too** (Greptile P1). Excluding ML from `allowlisted` had also taken ML out of the safety-critical halt check, which reused that variable. With the halt on, an ML candidate reusing a safety-critical actionId, with a permitted label and an approved strategy, stayed eligible and could apply after review. The halt now asks whether the action is safety-critical, whatever the source; `allowlisted` only means "may take the shortcut".
7. Tests in `shared/instructional-safety/evaluate.test.ts` for each of the above. They include a strategy-bearing ML candidate on every safety-critical id under the halt, which is never eligible, even after review (Greptile P2). They include a forged "approved, no review" ML decision, and a sweep of every flag combination × opt-in × registry strategy × actionId × permitted label (about 21,000 cases), none of which auto-applies.

## Not in this PR: decision required
- **DR-05 (product + safety): which observable target, if any, may a landscape bandit use under ADR-004?**
  - Options:
    1. Re-scope to a permitted observable target, e.g. `observable_independent_accuracy` per landscape, shadow-only.
    2. Add a new permitted class. This needs registry approval and a consented pilot (ADR-004).
    3. Defer.
  - A "preference" or "engagement" reward collides with the banned targets (`engagement`, `intent`, `motivation`). Do not add a label just to make the ticket fit.
  - Owner: OWNER TO CONFIRM. Likely candidates: the reviewers recorded on every approved row of `shared/instructional-safety/strategyRegistry.ts`, the clinical reviewer ("Dr. Alex Chen — BCBA") and the product-safety reviewer ("Jordan Lee — Product Safety").
- **After DR-05:**
  - a shadow-only producer that writes `source: "ml"` decisions to `instructional_decisions`, behind a flag that is off by default;
  - a per-child temporal-holdout comparison against the deterministic baseline.

## Definition of done for the ticket
- This PR merged, with its tests green in CI.
- **The human safety review below recorded**, with reviewer, date and outcome.
- DR-05 decided.
- An advisory producer logging for one release cycle in a deployed environment, with dated evidence.
- The AUX-120 review item recorded.

## Human safety review of #184 and #186: REQUESTED, NOT YET DONE

**For:** the clinical reviewer (Dr. Alex Chen, BCBA) and the product-safety reviewer (Jordan Lee),
the reviewers named on the approved rows of `shared/instructional-safety/strategyRegistry.ts`.

**Why a human review is needed.**
- Both PRs passed engineering review and CI.
- The ticket's AC asks for "a code review [that] confirms no path exists for the model to override a
  safety invariant". That is a safety judgement, not an engineering one.
- Until it's recorded here, the gate counts as engineering-verified only.

**What changed, in one paragraph.** No machine-learning model exists yet, and nothing in the app
produces ML suggestions today. These PRs decide, ahead of time, what an ML suggestion would be allowed
to do if one ever reached the instructional safety gate.

### The invariants

Each one has a test that fails if the rule is removed. Engineering checked this on `main` @ `788ddef`
on 2026-10-06 by deleting each rule and re-running the 39 gate tests.

| # | Invariant | Where it is enforced | Tests that prove it | Tests failing when removed |
|---|---|---|---|---|
| I1 | An ML suggestion without a target on the permitted list (`observable_independent_accuracy`, `observable_prompt_level`, `observable_self_latency_change`) is rejected. A missing or unknown target is rejected too (deny by default), and this is checked before anything else | `evaluate.ts`, first step | "rejects ML targets that are not on the permitted list", "checks the ML target first…" | 2 |
| I2 | An ML suggestion never takes a shortcut. The child's own Break/Stop requests, the safety-critical accommodations, the choice floor and display-only items are approved without the strategy registry, and only non-ML sources may use those routes. An ML suggestion for the same action goes through halts, pilot opt-in, the registry and human review | `evaluate.ts` (`mayTakeShortcuts`) | "an ML candidate cannot borrow a learner-support, safety-critical or choice-floor approval", "the same actionIds keep their deterministic approvals for non-ML sources" | 2 |
| I3 | The safety-critical halt stops every source, ML included | `evaluate.ts` (halt checks the action, not the source) | "the safety-critical halt stops a strategy-bearing ML candidate, even after review" | 2 |
| I4 | ML is advisory only: an ML decision is applied only after a reviewer approves it in the review queue, whatever the gate or registry says | `commit.ts` (`canAutoApply`, the only place a decision becomes applied) | "canAutoApply never applies an ML decision without reviewer approval…", plus a sweep of about 21,000 flag × opt-in × strategy × action × target combinations where none auto-applies | 1 |
| I5 | An ML decision can never displace a rule's decision on the same target (e.g. the landscape). It can only fill a target no rule claimed | `gate.ts` (rules resolved before ML) | "a deterministic decision keeps the landscape even when an ML decision is listed first", "an ML decision can only fill a target no deterministic decision claimed" | 1 |
| I6 | No production code outside the gate builds an ML suggestion | CI guard `scripts/ci-ml-target-labels.sh` | Its self-test: 6 must-fail cases (quoting, indirection, template strings), 3 must-pass, repository clean | (self-test) |

### Questions for the reviewers

These are the judgements engineering can't make.
1. **(Clinical) I2.** A child's own Break/Stop request still applies immediately. An ML *suggestion* of a
   break would wait for human approval. Is that delay acceptable, or should an ML-suggested break be
   handled differently?
2. **(Safety) I3.** Under the safety-critical halt, ML suggestions of safety-critical actions are
   stopped, not exempted. Is that the intended behaviour of the halt?
3. **(Safety) I4/I5.** After human approval, an ML suggestion may fill a target no rule claimed. Until
   DR-05 is decided, should approved ML suggestions instead be logged only and never applied?
4. **(Both) I1.** Is the three-target permitted list right? Who may add a target, and what record does
   adding one require?
5. **(Both)** Is any safety invariant missing that an ML suggestion could affect? For example: Talk always
   available, the choice floor, or crisis escalation.

### Review record

Fill in one row per reviewer. A finding becomes its own ticket and PR, ahead of the remaining Wave-1
work.

| Reviewer | Role | Date | Outcome (approve / approve with findings / reject) | Findings → ticket |
|---|---|---|---|---|
| Dr. Alex Chen | Clinical (BCBA) | | | |
| Jordan Lee | Product safety | | | |
