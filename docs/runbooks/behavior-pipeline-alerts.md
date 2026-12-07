# Runbook: Behavior pipeline alerts

Source of instrument names: `server/observability/metrics.ts`. Grafana: `auxel-behavior` dashboard. Alert rules: `deploy/observability/prometheus-rules.yml` group `auxel.behavior`.

## Signals

| OTEL instrument | Typical Prometheus name | Meaning |
|-----------------|-------------------------|---------|
| `behavior.pipeline.runs` | `auxel_behavior_pipeline_runs_total` | Cache-miss computes |
| `behavior.pipeline.errors` | `auxel_behavior_pipeline_errors_total` | Compute exceptions |
| `behavior.pipeline.duration_ms` | `auxel_behavior_pipeline_duration_ms_milliseconds_*` | Compute histogram |
| `behavior.pipeline.outcomes` | `auxel_behavior_pipeline_outcomes_total` | Success, failure, or Redis-degraded fallback |
| `behavior.pipeline.output_validation_failures` | `auxel_behavior_pipeline_output_validation_failures_total` | Malformed results refused by the response contract |
| `behavior.pipeline.evidence_missing` | `auxel_behavior_pipeline_evidence_missing_total` | Recommendations without approved passages while evidence is on |
| `behavior.pipeline.cache_hit` / `cache_miss` | `*_cache_hit_total` / `*_cache_miss_total` | Soft Redis cache |
| `behavior.pipeline.events_truncated` | `*_events_truncated_total` | Load hit `BEHAVIOR_PIPELINE_MAX_EVENTS` |
| `behavior.cache.redis_unavailable` | `*_redis_unavailable_total` | Get/set/invalidate errors (graceful miss) |
| `behavior.loader.shadow.*` | `*_shadow_*_diff_count_total` | Shadow vs legacy mismatch |
| `behavior.apply.total` / `duplicate` | `auxel_behavior_apply_total` / `*_duplicate_total` | Apply attempts / 409 |
| `crisis.eval.truncated_input` | `auxel_crisis_eval_truncated_input_total` | Crisis ran on truncated recs |

## Alert → action

### BehaviorPipelineErrorRate

1. Check API 5xx on `/api/behavior/recommendations` and `/api/behavior/journey`.
2. Inspect Node logs around `behavior.pipeline.run` spans (`child.id` attribute).
3. Confirm Postgres: `idx_behavior_events_child_occurred_id` exists; `behavior_data_revision` column present.
4. Rollback is **app config first** (`BEHAVIOR_WINDOW_LOADER=legacy`). Do not drop 055/056/057.

`BehaviorPipelineErrorRateCritical` pages at 20% over a shorter five-minute window. The warning calls for investigation; the critical alert means caregiver recommendations are materially degraded.

### BehaviorPipelineLatencyHigh

Budget: cache-miss p95 **< 2500ms**, cache-hit p95 **< 300ms** (staging, see `docs/BEHAVIOR_B1_PERF_BUDGET.md`).

1. Confirm loader mode. `active` windowed COUNT + cursor pagination is heavier than `legacy` (limit 200).
2. Run `scripts/profile-behavior-event-counts.sql` and clamp `BEHAVIOR_PIPELINE_MAX_EVENTS` to `[500, 15000]`.
3. If 056 was not applied CONCURRENTLY in prod, check sequential-scan on `behavior_events`.

`BehaviorPipelineLatencyCritical` pages when cache-miss p95 remains above five seconds for ten minutes.

### BehaviorPipelineOutputValidationFailure

1. Confirm the server refused the malformed result; it must not be returned to a caregiver.
2. Find `behavior_pipeline_output_validation_failed` in logs and correlate it with the current release.
3. Reproduce using a non-identifying input shape and compare the result with `behaviorRecommendationsSchema`.
4. Roll back if the contract cannot be restored immediately.

### BehaviorEvidenceMissing

1. Confirm RAG evidence is enabled in the affected environment.
2. Check corpus ingestion, approved intervention tags, and evidence-index availability.
3. Keep the honest E3/no-evidence response. Never fabricate a passage or bypass approval to make the metric disappear.

### BehaviorCacheHitRatioLow

Cache is **soft**. Identity is `prefix:pipeline:{childId}:{revision}:{windowDays}:{dimensions}`.

1. High `behavior_data_revision` churn (ABC/tablet/apply/complete/profile upsert) is expected to miss.
2. Confirm `PIPELINE_CACHE_TTL_SEC` (default 600) and Redis SCAN invalidation on writes.
3. Redis outage degrades to recompute; see `BehaviorCacheRedisUnavailable`.

### BehaviorEventsTruncatedElevated / CrisisEvalTruncatedInput

Truncation is **informational**. Ranking, confidence, and `requiresHumanReview` do not change. Crisis is **not** auto-suppressed.

1. Profile 7/28/90d p99 counts; raise cap if p99 × 1.5 is still ≤ 15000.
2. Product sign-off if a child routinely truncates at 15000 — do not silently drop crisis.

### BehaviorShadowLoaderDiff

Keep `BEHAVIOR_WINDOW_LOADER=shadow` (legacy still served). Investigate pattern-set / top-3 intervention mismatches. Auto-rollback: set `legacy`.

### BehaviorApplyDuplicateSpike

409 on the same client UUID is correct. Spike with unique keys suggests client not generating UUIDs or colliding hashes.

## Non-goals

- Changing clinical crisis thresholds.
- Treating Redis as system of record for recommendations.
