# BLM measurement fixes (rulesets blm-ruleset-3 to blm-ruleset-6)

This document records the intended behaviour, governance and responsibilities for the BLM corrections that follow the C0 audit (`docs/architecture/BLM_AUDIT_AND_PROGRAM_REVIEW.md`) and the owner's measurement-validity review of 2026-11-04. It was written before the code.

**The principle:** a pattern may claim only what its inputs measure, and it must say "not enough information" rather than turn thin or missing data into a finding.

## 1. Intended behaviour

| # | Change | Before | After | Audit ref |
|---|---|---|---|---|
| M1 | **Loader covers the trend window** | `loadPipelineEvents` loaded `[now − windowDays, now]`, but trend metrics compare `[now − 2w, now − w)` with `[now − w, now)`. The prior half was always empty, so `SEVERITY_RISING` and `SEVERITY_EASING` could never fire on the crisis input or with `BEHAVIOR_WINDOW_LOADER=active`. | The loader loads `[now − 2 × windowDays, now]`. The in-window counts and the window itself are unchanged; out-of-window events are excluded from window metrics by `partitionEventsByWindow`, as before. The legacy loader (latest 200 rows) now reports `EVENTS_TRUNCATED` when the trend range holds more rows than it loaded. | B-04, D07 |
| M2 | **Sample sufficiency** | A pattern whose count-based confidence was 0 (its count below the threshold already used by `confidenceFromCount`) was still emitted. It drove suggestions, could be "action" severity and could set `clinicianReviewRequired`. | Such a pattern is not emitted. The pipeline adds the warning code `INSUFFICIENT_SAMPLE` so the caregiver surface can say "not enough information yet". No new thresholds: the cut-off is each pattern's own existing count threshold. | B-02, B-03, D11 |
| M3 | **`SEVERITY_EASING` sufficiency** | Fired on any drop in the high-severity share once a prior high existed, at a fixed confidence of 0.7. One prior entry could look like improvement. | It requires at least 2 high-severity entries in the prior half (`severityEasingMinPriorHighCount: 2`), which mirrors `SEVERITY_RISING`'s existing requirement of 2 recent highs. | D (§7 table) |
| M4 | **`LOW_RECOVERY_RATE` abstains without a channel** | Fired when there was no tablet communication in the window. Its own rationale said "cannot be assessed", yet it reported "unrecovered" episodes and suggested regulation steps. | It is not emitted when the recovery-confidence rule is `no_communication_channel` or `near_miss_exposure_uncertainty`. The same applies in the legacy copy. | B-01, B-05, D04 (partial) |
| M5 | **`LOW_RECOVERY_RATE` says what it measures** | Labels said "Slow return to communication after intensity" and "takes a while to start communicating again"; the summary said "unrecovered". | Label: "Talk use after logged hard moments". The plain name and summary describe Talk use within 24 hours and say this doesn't show how the child felt or when they calmed down. The ID and the wire field `unrecoveredCount` are kept for compatibility; their meaning is "episodes with no Talk use within the pairing window". | F3, D04 |
| M6 | **Regulation counted in episodes** | `regulationRequests` counted enter **and** exit events, so one calm break (open + "Ready for more") met the threshold of 2 for "frequent". | It counts `regulation_enter_requested` only: one per calm-break opening. Copy says "the calm break was opened N times". It doesn't claim the child asked, because an opening may be caregiver-initiated. | D06, §3 C |
| M7 | **A→B copy is descriptive** | "X often precedes Y"; plain name "the same thing often happens right before a hard moment". | The summary says how many times the entries were logged with X recorded as what happened before Y. The plain name attributes it to the parent's logs. The pipeline doesn't check order or consequence, so the copy no longer implies either. | D03, B-09 (copy only) |
| M8 | **Engagement and tag copy** | "Your child is communicating steadily on the tablet"; tag summary "high-severity entries" while counting high-intensity episodes. | "Talk on the tablet was used steadily", because use is not communication competence (INV-17). The tag summary says "high-intensity entries (rated high or tagged as intense)", matching the counted scope. | §7 table, INV-17 |
| M9 | **`HIGH_PROMPT_DEPENDENCY` wording guarded** | The caregiver label and plain name already said "lessons started more than completed"; only the ID implies prompt level, and nothing stopped the copy drifting toward it. | No code change: a regression test fails if any label, plain name, title or summary claims prompt dependency. The ID rename to a lesson-completion ID is listed for the owner. | D05 (label only) |
| M10 | **Deterministic A→B ordering** | Trigger loops were sorted by count only. Ties kept insertion (event) order, so `instanceKey`, trace order and the gate's sign-off key (`trace[0]`) followed event order. | Sort by count, then by normalised `antecedent::behavior` key. The display labels remain the first logged wording. | B-07, F1 |
| M11 | **R2 reachable** | R2 needed ≥3 distinct antecedents from A→B *patterns*, but at most 2 are emitted, so it was unreachable. | R2 reads the distinct antecedents of all qualifying trigger loops in `metrics.triggerLoops`. Priority stays 2, so it has no effect on the clinician-review flag. | D14 |
| M12 | **Suppression bookkeeping** | Duplicate cooldown entries per path; an emitted intervention could also be listed as suppressed. | Suppressions are de-duplicated by (intervention, reason), and an intervention that is emitted is removed from `suppressed`. Cooldown *meaning* (shortest path wins) is unchanged until the owner decides H-3. | B-06 (bookkeeping) |
| M13 | **Final ruleset and sign-off packet** | `blm-ruleset-2` | Each of the four PRs bumps the ruleset (3, 4, 5, 6), so every merge into `main` passes the fingerprint test and the BLM wall, and the cache key changes each time; no result computed under an earlier rule set is served. M13 is the last bump (`blm-ruleset-6`), the BCBA sign-off packet for it, and the results section. `release/blm-signoffs.json` stays empty: nothing is signed. | C-2 F6 |

## 1a. Delivery: four stacked PRs

Each PR is based on the one before, merges in order, and carries its own ruleset bump and BLM wall-exception entry (`approvedBy` left for the owner).

| PR | Fixes | Ruleset |
|---|---|---|
| 1 | M1 loader trend window · M2 sample sufficiency · M3 `SEVERITY_EASING` sufficiency | `blm-ruleset-3` |
| 2 | M4 `LOW_RECOVERY_RATE` abstains without a channel (and R1) · M5 Talk-use wording · M6 calm-break episodes | `blm-ruleset-4` |
| 3 | M7 descriptive A→B copy · M8 engagement and tag copy · M9 `HIGH_PROMPT_DEPENDENCY` wording | `blm-ruleset-5` |
| 4 | M10 deterministic loop order · M11 R2 reachable · M12 suppression bookkeeping · M13 final ruleset and sign-off packet | `blm-ruleset-6` |

## 2. Governance

- **Owner approval:** these files sit behind the BLM CODEOWNERS wall (`shared/behavior/**`). Each PR needs owner review, and the owner fills `approvedBy` on that PR's entry in `release/blm-wall-exceptions.json`.
- **Production stays fail-closed:** `release/blm-signoffs.json` is unchanged (empty), so no BLM pair is actionable in production. These fixes change what is *detected* and *explained*, and the crisis engine's action-pattern input.
- **Thresholds:** no existing threshold was loosened or tightened to make a test pass. M2 reuses each pattern's existing count threshold; M3 mirrors an existing one; M6 fixes a counting unit, not the threshold. The per-pattern minimums for real use remain owner and clinical decision H-1.
- **Tests:** every change has a test that fails on the old code. They are the C0 reproductions, inverted.

## 3. Responsibilities

| Module | Responsibility after this change |
|---|---|
| `server/behaviorPhase3.ts` (`loadPipelineEvents`, `loadLegacyEvents`) | Supply every event the pipeline's metrics read (2 × window); report truncation over that range. |
| `shared/behavior/patternDetection.ts` | Metrics in the documented units (calm-break openings, not enter + exit); deterministic trigger-loop order; legacy patterns with M3/M4/M5/M8. |
| `shared/behavior/engine/matchers/*` | Registry matchers with M4/M5/M7. |
| `shared/behavior/engine/matchers/registry.ts` | Drop below-sample patterns (M2) before the cap of 10. |
| `shared/behavior/engine/pipeline.ts`, `warningCodes.ts` | Surface `INSUFFICIENT_SAMPLE` when a pattern was held back. |
| `shared/behavior/inferenceEngine.ts` | R2 on trigger loops (M11). |
| `shared/behavior/interventionRules.ts` | Suppression bookkeeping (M12). |
| `shared/behavior/patternTaxonomy.ts` | Caregiver labels and plain names that match the measurements. |

## 4. Not changed here (documented, needs a decision or a data model)

| Item | Why not now | Ref |
|---|---|---|
| Consequence analysis | Needs a consequence category model; free text grouped by string isn't analysis | D02 |
| Operational definitions and severity anchors | Needs clinical definitions and a versioned form | D01, D09 |
| Communication modality, help/break/stop requests in metrics | Needs a decision on what counts as communication beyond Talk taps | D10 |
| Real prompt-level measure | Needs prompt-level telemetry wired into an enabled rule | D05 |
| `analysisPeriod` (baseline vs intervention) | Its meaning in pattern windows is a design decision | D08 |
| `skillState` on the main path (R6/R7) | A new data dependency | D15 |
| A→B → `PAIR_ESCAPE_LOOP_WITH_REQUESTING` mapping | Escape function is not established; clinical decision | B-09, H-2 |
| Gate "any vs all" signed pairs | The ordering is now deterministic (M10), but the semantics are an owner decision | B-07, H-4 |
| Limit applied after the gate; `limit` suppression reason | Changes the HTTP contract | B-08 |
| Legacy matcher removal | A refactor; P1-2 | B-10 |
| Truncated data blocking suggestions | A product decision; the warning is surfaced | D16 |

## 5. Results (2026-11-05, final stack at `blm-ruleset-6`)

| Check | Result |
|---|---|
| Regression tests (`shared/behavior/engine/measurementFixes.test.ts`, `server/behaviorPhase3.trendWindow.test.ts`) | 25 tests across the four PRs. Each fix's tests failed before it (the C0 reproductions, inverted); the rest are allow cases. |
| Mutation check: each fix reverted on its own | 10/10 killed on the final stack (M1, M2, M3, M4 abstain, M4 R1 guard, M6, M10, M11, M12 emitted, M12 dedupe). M7 and M8 copy reverts are also killed (in PR 3 a test was added after the non-escalating A→B summary survived). |
| Full `vitest run` after each PR | PR 1: all pass when re-run (4 tests timed out at 5 s under load, then passed 15/15 alone); PR 2: 5,658 passed; PR 3: 5,661 passed; PR 4: 442 files, 5,665 passed, 16 skipped (baseline: 5,640 passed, 16 skipped) |
| `tsc --noEmit`, banned copy, `contracts:check`, `check:engine-inventory`, `ci-rag-isolation`, ruleset fingerprint | pass on every PR |
| `check:blm-evidence` (20 problems), `check:conformance` (140 missing) | fail identically on `main` before this work (pre-existing, unrelated) |
| BLM wall guards | each PR fails until the owner fills `approvedBy` on its own entry (rulesets 3–6). With a placeholder approval each passes against its base branch (simulated, then reverted). |
| ESLint on changed files | the only errors are the 2 already on `main` in `shared/behavior/analytics.test.ts` |

**Existing tests updated, and why.** Each one pinned a behaviour this work corrects; no assertion was weakened.

| Test | PR | Was asserting | Now |
|---|---|---|---|
| `shared/behaviorPatterns.test.ts` | 1 | `LOW_RECOVERY_RATE` from one logged moment | Two logged moments (M2) |
| `server/routes/registerBehaviorRoutes.evidence.test.ts` | 1 | Ideas from a one-event family (zero confidence) | A second matching entry, so a real A→B pattern yields the ideas (M2) |
| `shared/behavior/engine/forecastInvariance.test.ts` | 1 | Mocked `detectPatternsWithRegistry` | Mocks `detectPatternsWithRegistryDetailed`, the pipeline's entry point; the invariant is unchanged |
| `server/crisisBehaviorInput.test.ts` | 2 | `LOW_RECOVERY_RATE` for a child with no tablet data, alongside the data gap | The data gap only (M4) |
| `shared/behavior/analytics.test.ts` R1 | 2 | Urgent review from rising severity with no tablet data | A Talk channel that never follows a hard moment; R1 still fires (M4) |
| `shared/behavior/phase3.test.ts` cooldown | 2 | A suggestion from no-channel `LOW_RECOVERY_RATE` | Same cooldown assertion with a Talk channel present (M4) |
| `crisisCopy` test | 2, 3 | Old plain-name copy | New copy (M5, M7) |
| `RecommendationCard`, `AbcLog` tests | 3 | Old A→B plain names | New copy (M7) |
| `shared/behavior/analytics.test.ts` R2 | 4 | Hand-built insights with two antecedents on one pattern, a shape the detector can't produce | Trigger loops, 3 vs 2 antecedents (M11) |

Sign-off packets: `docs/clinical/signoff-packet-blm-ruleset-6.md` is the one to review; the intermediate rulesets are not meant to be signed. No sign-off was written.
