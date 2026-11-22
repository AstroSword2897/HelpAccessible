# PR #278: split, measurement quality and prompt level (Gate 2): intended behaviour

The owner reviewed #278 against the AuXel V1 gates. #278 mixed four features (BLM, Next Step, Adaptive UI, RAG), so it couldn't pass any single gate. It's split into one PR per gate. This PR, #278 itself, keeps only Om Patel's measurement commit (`f607ca8`), plus the review's changes.

## The split

| PR | Gate | Contents | Branch |
|---|---|---|---|
| 0 | 2 | BLM fixes M4–M13 (rule sets 4–6), which had merged into stacked branches | merged as #279 |
| **1** | **2** | **Measurement quality + prompt level (this PR)** | `feat/blm-end-to-end-evidence` |
| 2 | 4 | Reviewed evidence claims (RAG) | `feat/rag-evidence-claims` |
| 3 | 3 | Adaptive UI support levels | `feat/adaptive-support-levels` |
| 4 | 2 | Single-event support (draft until its evidence row is signed) | after this PR merges |
| 5 | 2 | Gate 2 evidence report: rule versioning + conformance results | after this PR |

**Dropped from #278:**
- the evidence attach inside the BLM loader, a duplicate of the route's join;
- the tie-break sort (M10 is already on `main`);
- the rewrite of the visual-schedule goal (the owner keeps the plain wording, so saved care-plan items stay recognised);
- storage wiring `main` already has (`e17fe43`).

## Intended behaviour

| Area | Behaviour |
|---|---|
| **Analysis period** | Patterns describe the intervention period. ABC entries marked `baseline` are counted but kept out of pattern counts and eligibility; baseline comparison stays "available, not used". Unchanged from `f607ca8`. |
| **Prompt level** | A tablet event with no prompt level counts as `unknown`, never as independent performance. Unchanged from `f607ca8`. |
| **ABC history cut off** | If the loader couldn't read every ABC entry for the trend window (`abcEventsTruncated`), the BLM **abstains**: no patterns, inferences or recommendations, reason `EVENTS_TRUNCATED`, and the caregiver sees "More observations are needed". A partial record of logged behaviour mustn't produce a conclusion. |
| **Tablet history cut off** | A tablet-event cap does **not** blank the BLM. It adds the warning `TABLET_EVENTS_TRUNCATED` and keeps the data-quality flag. Owner decision (2026-11-21): #278 withheld everything here, and a probe showed 5 ABC entries + 250 Talk taps over 25 days → 0 recommendations (6 on `main`). |
| **No ABC entries in the window** | A **warning** (`NO_INTERVENTION_OBSERVATIONS`), **not** abstention. Tablet-based patterns still run, as on `main`. Owner decision (2026-11-21): #278 withheld everything, which broke the approved M6 behaviour (two calm-break openings fire "often asks for a break") for families who only use the tablet. |
| **Crisis detection** | A safety path: it **never abstains** and counts **every** logged ABC entry, whatever its analysis period (`safetyEvaluation`, set only by `server/crisisBehaviorInput.ts`). Without this, a heavy logger whose ABC history hit the cap would get no crisis patterns, `pattern_threshold` couldn't fire, and its persistence counter would reset (review finding). Measurement quality is still computed and returned. |
| **Patterns endpoint** | `GET /api/behavior-events/patterns` uses the same `evaluateMeasurementQuality`, so the rules above apply there too. |

## Governance
- **Walled files** (`shared/behavior/engine/*`) are changed, so this PR bumps the rule set to **`blm-ruleset-7`**.
  - The rule fingerprint is unchanged, because no rule, threshold or outcome constant changed.
  - The bump records a change in what the BLM outputs (abstention and warnings), and keeps cached results from rule set 6 from being served (the version is part of the cache key).
- **Wall exception:** the entry for rule set 7 lists this PR's walled paths with `approvedBy: ""`. **Only the owner fills it.** Until then, the wall guard fails on purpose.
- **Unsigned rows:** the `check:blm-evidence` unsigned count is unchanged. The single-event row comes with PR 4.
- **Not merged without the owner's approval.**

## Responsibilities

| Module | Responsibility |
|---|---|
| `server/behaviorPhase3.ts` | Loaders report `abcEventsTruncated` separately from the tablet cap |
| `shared/behavior/engine/types.ts` | `PipelineLoadMeta.abcEventsTruncated` |
| `shared/behavior/engine/measurementQuality.ts` | Decide abstention (ABC truncation only) and report baseline/intervention counts |
| `shared/behavior/engine/warningCodes.ts` | `NO_INTERVENTION_OBSERVATIONS` and `TABLET_EVENTS_TRUNCATED` warnings |
| `shared/behavior/engine/pipeline.ts`, `shared/behaviorPatterns.ts` | Apply abstention; pass the warnings through |
| `client/src/pages/dashboard/AbcLog.tsx` | Show "More observations are needed" when the BLM abstains |
