# ADR 003: Behavior recommendations are derived-only

**Status:** Accepted  
**Date:** 2026-08-06  
**Deciders:** Architecture / Backend  

## Context

`GET /api/behavior/recommendations` returns ranked interventions from the deterministic behavior pipeline (`runBehaviorPipeline` / `runBehaviorPipelineCached`). Inputs are stored SoT rows: `behavior_events`, `tablet_events`, care-plan items, intervention completions, and related outcome checkpoints. Redis optionally caches `PipelineResult` by `(childId, maxOccurredAtMs)` with a TTL.

A risk is treating the Redis document (or a future `behavior_recommendations` Postgres table) as the sole source of truth, which would diverge from live ABC/tablet history and break cache-miss recomputation guarantees.

## Decision

1. **Recommendations are always derived** from SoT inputs at request time (or from a soft cache that is a pure function of those inputs).
2. **Forbidden:** creating a `behavior_recommendations` (or equivalent) Postgres table as the sole SoT for recommendation documents without a superseding ADR.
3. **Redis** (`behaviorPipelineCache.ts`) is a **soft cache only** — miss must recompute via `runBehaviorPipeline`; invalidate on new behavior/tablet writes where applicable.
4. **`outcome_snapshots`** remain legitimate **apply-time checkpoints** (audit of what was applied), not a live recommendations store.
5. CI guard: `scripts/ci-no-behavior-recommendations-sot.sh` fails if migrations/`shared/schema.ts` introduce a SoT recommendations table.

## Consequences

- API response schema stays unchanged; clients must not assume Redis presence.
- Schema evolution of recommendation payloads happens in shared Zod/types + pipeline, not via historical DB row rewrites.
- Compaction/retention of ABC/tablet events must consider that recommendations recompute from retained inputs.

## References

- [ARCHITECTURE.md](../ARCHITECTURE.md) — Behavior Pipeline Cache
- [`server/behaviorPipelineCache.ts`](../../server/behaviorPipelineCache.ts)
- Storage plan Epic C
