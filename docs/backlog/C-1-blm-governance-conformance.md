# C-1: BLM governance and the heuristic feedback loop (Block C, BLM first)

**Status:** Ticket doc and evaluation (2026-10-16). Findings need owner (and BCBA) decisions before any
change to walled BLM code. Tests in §6 are added outside the BLM wall.
**Scope:** the caregiver-support path: ABC observations, the BLM pipeline (B1-B7), recommendation
selection, the instructional safety gate, care-plan apply, completions and outcomes, and the BLM's own
feedback loop (outcome calibration). How the planned RAG evidence feedback (plan E.8, E.8a, ADR-015)
attaches to it.
**Requirement sources:** `v1_intel` §5 (BLM), §6 (heuristic model), §8 (safety gate); ADR-004; ADR-015;
`docs/behavior-evidence-map.md` (its own policy); plan §2.1 authority table.

## 1. How the loop works today (code reading)

1. ABC events and tablet events in a 28-day window go to `runBehaviorPipeline` (`shared/behavior/engine/pipeline.ts`).
2. B2 matches patterns; B3 `scorePatterns` gives each a confidence.
3. **Feedback (B7 → B3):** for caregiver recommendations `server/behaviorPhase3.ts:286` turns
   `applyOutcomeFeedback` on (`?? true`); the crisis path turns it off. `applyOutcomeFeedbackToPattern`
   (`outcomeCalibration.ts`) then:
   - adds **+0.05** confidence when a completion happened in the last 7 days;
   - caps confidence at **0.6** when "recommended" ≥ 3 times with 0 completions in 28 days.
4. B6 `evaluateInterventionRecommendations` (`interventionRules.ts`) ranks interventions by
   `effectivePriority = basePriority + severityBoost + round((1 - confidence) × 10) + escalationBoost`,
   lowest first. `escalationBoost` is **-25** for an intervention "recommended" ≥ 3 times with 0
   completions.
5. Each selected intervention is passed to the safety gate's `evaluate()` and the decision is attached
   (`eligible`, `reviewState`, `evidenceTier`, `requiresHumanReview: true`).
6. The caregiver applies selected ranks (`POST /api/care-plan/apply-recommendations`). This writes care-plan
   items and an outcome snapshot whose `recommendationIds` is the whole recommendation list at that moment.
7. "Recommended" counts in steps 3-4 are the number of **outcome snapshots** in the window listing the
   intervention, that is, how many times the caregiver applied *any* recommendation while it was on the list.
   Completions come from `intervention_completions`.

## 2. Governance evaluation

| Requirement | Source | Status | Evidence |
|---|---|---|---|
| Deterministic: same inputs give the same decision | v1_intel §6 | **Met** | Pure functions of events, context and `now`; golden and invariance tests (`pipeline.golden.test.ts`, `forecastInvariance.test.ts`); C-1 test 2 |
| Rule identifiers explain each selection | §6 outputs | **Met** | `ruleId` = `PATTERN→INTERVENTION` on every trace step |
| A rule-set version in the output | §6 ("rule configuration") / plan §8 `RULESET_VERSION` | **Missing** | No version anywhere in the output or the pipeline cache key (F6) |
| No-recommendation fallback | §6 outputs | **Met** | Empty list plus a "no pattern met thresholds" summary |
| Evidence sufficiency per selection | §6 outputs | **Partial** | `evidenceLevel`/`citationKey` per intervention; not tied to the evidence map's sign-off state |
| Clinical sign-off before production | evidence map policy: "BCBA sign-off before any production release"; strength ≥ Moderate | **Not met** | All 11 rows `draft`, sign-off `_Pending_`; `HIGH_CONTEXT_TAG_LOAD` is Emerging but drives two live interventions (F3) |
| Safety gate validates eligibility | §8, ADR-004 | **Partial** | `evaluate()` runs at selection, but with `childId: 0` and default flags (no child-specific halt or opt-in), and apply ignores its result (F2) |
| One source of truth for approval | ADR-004, evidence map | **Not met** | The gate registry marks 8 interventions `approved`; the evidence map marks every row `draft` (F3) |
| Feedback loop documented for clinical review | `outcomeCalibration.ts:3` says "formulas documented for BCBA review; see docs/behavior-evidence-map.md" | **Not met** | The map has no calibration section |
| Feedback attribution matches its intent | `outcomeCalibration.ts` comments | **Not met** | F1 |
| BLM walled from unreviewed change | CODEOWNERS, `ci-*-blm-untouched` | **Met** | `shared/behavior/engine/`, `interventionRules.ts`, `interventionCatalog.ts` owned by the owner |
| No ML / LLM input to decisions | v1_intel §6, ADR-004 | **Met** | No model call in the pipeline; ML only via `source: "ml"` at the gate |
| RAG cannot change scores or ranking | §5, §6, ADR-015 | **Not yet testable** | RAG not built; C-1 test 3 fixes the invariant RAG-1 must keep |

## 3. Findings

**F1. The feedback loop credits and penalises the wrong things.** Low in measured effect, wrong in design.
- Across the 8 golden fixtures, an unrelated completion or unrelated applies shift priorities by 1 point
  and never change the order. They can create ties: in `severity_rising`, two interventions tie at 53.
- The trace, though, tells caregivers and clinicians that confidence went up or was capped for reasons
  unrelated to the pattern.
- Confirmed by `test/conformance/blm.conformance.test.ts`: confidence goes 0.80 → 0.85 for an unrelated
  completion, and is capped to 0.60 for unrelated applies.
- **Boost:** any completion in the last 7 days raises every detected pattern's confidence by 0.05,
  including patterns the completed intervention has nothing to do with (`scorePatterns.ts:26-36`).
- **Cap:** the counts are summed over all interventions (`scorePatterns.ts:41-42`). One completion of
  anything removes the cap for every pattern. Three applies containing anything, with no completions,
  caps every pattern. The comments describe a per-intervention rule.
- The input is caregiver behaviour (apply and complete clicks), not the child's outcome, so the loop
  measures engagement and feeds it back into the child's pattern confidence.

**F2. Applying to the care plan does not consult the safety gate.** Medium (governance); no live impact
today. Confirmed at the route level: with the first recommendation marked `eligible: false`, apply still
inserts it (`server/routes/registerBehaviorRoutes.gate.test.ts`).
- `carePlanPatchFromRecommendations` and the apply route never read `eligible` or call `commit()`.
- Every current intervention returns `eligible: true`, so nothing ineligible can be applied today.
  However, `LOG_ABC_WITH_CONTEXT_TAGS` comes back `reviewState: draft, reason: not_approved` and is
  appliable.
- This conflicts with the plan's authority table ("safety gate = whether it may be applied").

**F3. Clinical approval has two disagreeing records, and the stricter one is not met.** High as a
release gate: the evidence map's own policy blocks production until BCBA sign-off. See §2.

**F4. Two feedback rules push the same case in opposite directions.**
- For an intervention applied ≥ 3 times and never completed, B6 adds -25 to its priority, which ranks it
  **higher** (lower sorts first; named `escalationBoost`). `outcomeCalibration.ts:16` calls the same
  number a "penalty".
- Meanwhile B3 caps the pattern's confidence at 0.6, which ranks it **lower**.
- The intended direction (escalate a neglected recommendation, or step back from it) is undocumented.
  It needs a clinical decision.

**F5. "Times recommended" counts care-plan applies, not times shown.** Low (naming and documentation).
The context field says "times each intervention appeared in outcome snapshots", but snapshots are only
written on apply. A recommendation shown 50 times and never applied counts 0.

**F6. No rule-set version.** Low. Recommendations cannot be traced to the rule configuration that made
them. A deploy that changes rules can serve cached rankings from the old rules for up to 10 minutes
(cache key has no rules version, TTL 600 s).

## 4. What this means for the RAG feedback loop (plan E.8, E.8a)

The BLM already runs a heuristic feedback loop. F1 is exactly the attribution error E.8a forbids for RAG:
a signal about one thing (a completion, a click) adjusting something else (every pattern). So:

1. **RAG marks never enter the BLM loop.** Caregiver "helpful / not helpful" marks on evidence go only to
   evidence weights (E.8a). They are not completions, not applies, and never reach
   `RecommendationEngineContext`. RAG-1 test 3 (ranking identical with RAG on or off) is extended to run
   **with outcome feedback on**, as production runs it.
2. **One attribution rule for both loops:** a signal adjusts only the item it is about. For the BLM that
   means calibration per (pattern, intervention), which needs the F1 decision. For RAG it means per
   (evidence record, intervention) weights.
3. **Same release discipline:** each loop's parameters are versioned (F6 for the BLM, weight versions for
   RAG), documented for clinical review, and changed only with a recorded decision.
4. **Caregiver-facing explanation:** today the trace says "confidence +0.05" or "capped at 0.6" without
   naming the completion that caused it. When RAG annotations ship (E1-E3), the card shows two clearly
   separate things: why this was recommended (BLM rule ids, calibration impacts) and what published
   sources say (RAG). Neither is presented as the other.
5. **Order of work:** settle F1 and F4 (owner + BCBA), add the rule-set version (F6), then build RAG
   feedback (RAG-3). Building RAG feedback on top of a loop with known attribution errors would make the
   two impossible to evaluate separately.

## 5. Decisions needed (owner; BCBA where marked)

1. **F1:** make calibration per pattern and intervention (boost only the patterns a completed intervention
   addresses; neglect counted per intervention), or switch outcome feedback off for caregiver
   recommendations until a BCBA approves the formulas. BCBA.
2. **F4:** a neglected recommendation should rank higher (escalate) or lower (step back)? BCBA.
3. **F2:** must apply refuse an item whose gate decision is not `approved` (or not `eligible`)? And should
   `evaluate()` receive the real child and flags?
4. **F3:** which record is authoritative for approval, and who signs the 11 rows; whether
   `HIGH_CONTEXT_TAG_LOAD`'s interventions stay live at Emerging strength. BCBA.
5. **F6:** add `RULESET_VERSION` to the output and the cache key (walled code; owner as code owner).

## 6. Tests added (outside the BLM wall, `test/conformance/`)

1. Every recommendation carries a gate decision and rule ids.
2. Determinism with outcome feedback on, as production runs it.
3. The invariant RAG must keep: removing everything except BLM inputs leaves the ranking unchanged. This
   is the baseline for RAG-1 test 3.
4. Every live pattern→intervention pair has an evidence-map row.
5. F1 and F2 as `it.fails`: they state the intended behaviour, pass while the defect is present, and
   fail the day it is fixed, so the fix must update them deliberately.

## 7. Conformance matrix

The BLM rows of `docs/FUNCTIONAL_CONFORMANCE.md` are written with this ticket. Other route groups follow
in later C tickets.
