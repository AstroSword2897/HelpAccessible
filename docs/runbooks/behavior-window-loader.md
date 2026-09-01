# Behavior window loader (`BEHAVIOR_WINDOW_LOADER`)

Code: `server/behaviorSafetyFlags.ts`, `server/behaviorPhase3.ts` (`loadPipelineEvents`), `server/journeyEngine.ts`.

Flag availability is **not** clinical approval.

## Modes

| Value | What is served | Extra work |
|-------|----------------|------------|
| `legacy` (default) | Last 200 ABC + 200 tablet (offset pagination) | None |
| `shadow` | Same as legacy | Also runs windowed loader; increments shadow diff counters if pattern set or top-3 intervention IDs differ |
| `active` | Windowed cursor load (`occurred_at DESC, id DESC`) with COUNT + cap | Truncation flags in `metricsDigest` |

## Soak and flip

1. **B1:** Profile 7/28/90d volumes (`scripts/profile-behavior-event-counts.sql`) and run `scripts/load-test-behavior-recommendations.ts` on staging. Record p95 in `docs/BEHAVIOR_B1_PERF_BUDGET.md`.
2. **Shadow (≥ 7 days):** `BEHAVIOR_WINDOW_LOADER=shadow`. Watch `BehaviorShadowLoaderDiff`. Do not flip if diffs are non-zero without a signed explanation (time-window vs last-N is expected for heavy children).
3. **Active:** `BEHAVIOR_WINDOW_LOADER=active` after shadow soak and B1 budgets met.
4. **Auto-rollback:** set `BEHAVIOR_WINDOW_LOADER=legacy`. No schema rollback. Idempotency table (055) stays; replay protection continues.

## Caps

`BEHAVIOR_PIPELINE_MAX_EVENTS` defaults to **8000**, clamped **500–15000**. Truncation sets `EVENTS_TRUNCATED` and digest flags only.

## Crisis input (decoupled)

Crisis evaluation uses [`loadCrisisPatternInput`](../server/crisisBehaviorInput.ts) — always windowed, no Redis recommendation cache. **`BEHAVIOR_WINDOW_LOADER` does not affect crisis pattern input** (only caregiver recommendations / journey behavior-event reads).

See [BEHAVIOR_CRISIS_COUPLING_DEBT.md](../BEHAVIOR_CRISIS_COUPLING_DEBT.md) for remaining truncated-input product debt.
