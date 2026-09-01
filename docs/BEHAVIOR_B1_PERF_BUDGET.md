# B1 — Behavior event volume and recommendation latency budget

**Owner:** backend engineer on the rollout ticket. **SLA for this doc:** fill after the first staging profile; update when cap or loader mode changes.

## Volume profile

Run `scripts/profile-behavior-event-counts.sql` against staging (or a read replica). Record:

| Window | ABC p50 | ABC p95 | ABC p99 | ABC max | Tablet p99 |
|--------|---------|---------|---------|---------|------------|
| 7d | _staging_ | _staging_ | _staging_ | _staging_ | _staging_ |
| 28d | _staging_ | _staging_ | _staging_ | _staging_ | _staging_ |
| 90d | _staging_ | _staging_ | _staging_ | _staging_ | _staging_ |

**Cap rule:** `BEHAVIOR_PIPELINE_MAX_EVENTS = clamp(ceil(p99_90d * 1.5), 500, 15000)`. Code default remains **8000** until this table is filled from `scripts/profile-behavior-event-counts.sql` on staging.

## Latency budget (staging)

Script: `scripts/load-test-behavior-recommendations.ts`  
Target mix: ~20 concurrent caregivers, ~3 req/s, ~70% repeated `childId` (cache hits).

| Path | p50 | p95 | p99 | Limit |
|------|-----|-----|-----|--------|
| Cache miss (compute) | | | | **p95 < 2500ms** |
| Cache hit | | | | **p95 < 300ms** |

**Gate:** missing staging p95 **blocks** `BEHAVIOR_WINDOW_LOADER=active` at 100% (shadow may continue).

## Unit test gate (local CI)

`shared/behavior/engine/pipeline.test.ts` — deterministic fixture (`buildPerfCase` + `FIXED_NOW`):

| Metric | Warm-up | Samples | Gate |
|--------|---------|---------|------|
| Total pipeline `stageDurationsMs.total` | 5 iterations | 20 | **median ≤ 100ms** |

This is a regression guard on the hot loop (no Redis/DB/network). It is **not** a production SLO. Staging p95 for cache-miss compute remains **&lt; 2500ms** in the table above.

## Notes

- Legacy loader (`limit 200`) is not comparable to windowed COUNT + cursor load; quote which mode was used.
- Truncation must stay informational; do not “fix” latency by dropping crisis or changing ranking.
