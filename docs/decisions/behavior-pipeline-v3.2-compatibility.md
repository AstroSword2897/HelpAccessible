# Behavior pipeline v3.2 — compatibility record

Engineering-only hardening. No change to recommendation ranking, suppression, or clinical policy.

## Surface compatibility

| Surface | Old | New | Decision |
|---------|-----|-----|----------|
| `engineTrace.warnings` | `string[]`, mixed code/text | `string[]`, stable codes only | Semantic cleanup; server consumers use `.includes("PROFILE_INCOMPLETE")` only |
| `analysis.meta.warnings` | `string[]` | `string[]`, codes only | Same; counts in `skippedEventCount` |
| `stageDurationsMs.b1_windowing` | metrics duration | **Dual-write** with `b1_metrics` | Deprecated alias; remove next major window |
| `stageDurationsMs.b1_metrics` | — | same value as `b1_windowing` | Preferred name for ops |
| `clinicianReviewRequired` | trace-only | top-level on `PipelineResult` | Additive; cache fallback from trace |
| Cached payload | naked `PipelineResult` JSON | envelope `cacheSchemaVersion: 2` | Old entries miss cache (recompute) |
| Golden caregiver projection | patterns, recs, metricsDigest | unchanged fields | Byte-equivalent |

## Warning codes (wire)

`PROFILE_INCOMPLETE`, `EVENTS_SKIPPED`, `EVENTS_TRUNCATED` — canonical order on serialize.

## possibleAdverse

Observational only (trace / outcomeImpacts). Does not alter ranking, confidence, or suppression.

## Consumer search (2026-08-31)

- `journey/feedback.ts` — code includes only
- `behaviorPatterns.ts` — passes meta warnings through
- Tests — code assertions only
- No server path displays free-text warning strings
