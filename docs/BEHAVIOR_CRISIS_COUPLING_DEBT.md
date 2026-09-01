# Tech debt — Crisis behavior input (post-decoupling)

**Resolved (2026):** Crisis `pattern_threshold` no longer calls `loadBehaviorRecommendations`. It uses [`loadCrisisPatternInput`](../server/crisisBehaviorInput.ts) in [`crisisEngine.ts`](../server/crisisEngine.ts).

## Current behavior

- **Always windowed:** `loadPipelineEvents` with `BEHAVIOR_PIPELINE_MAX_EVENTS` cap (same cursor pagination as the active recommendation loader).
- **No Redis recommendation cache:** crisis runs `runBehaviorPipeline` directly (pattern detection only; no intervention ranking side effects).
- **Independent of `BEHAVIOR_WINDOW_LOADER`:** caregiver recommendation mode (`legacy` / `shadow` / `active`) affects recommendation UX only, not crisis pattern input.

Truncation metadata is still attached (`crisis.eval.truncated_input`, evaluated reason string) but **does not** change:

- clinical thresholds
- auto-suppression
- `requiresHumanReview`
- ranking / confidence

F-clinical (minimum ABC count before crisis fires) remains a **separate product gate** and was intentionally not implemented in this hardening pass.

## Remaining debt

- **Truncated-input product decision:** when `eventsTruncated` is true, crisis still evaluates `pattern_threshold` on the loaded (possibly capped) window. Metrics fire (`auxel_crisis_eval_truncated_input_total`); ops should watch volume on heavy children. Product may later choose continue / delay / page on `CrisisEvalTruncatedInput` only.
- **Shadow/active loader flips** should be reviewed against caregiver recommendation UX and alert volume — crisis input path is already windowed regardless of loader mode.

## Follow-up (not this change)

- Product sign-off on truncated-input crisis handling for children who routinely hit `BEHAVIOR_PIPELINE_MAX_EVENTS`.
- F-clinical minimum ABC gate (if product requires).
