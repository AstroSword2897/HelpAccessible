# BLM verification harness

## What it proves

End-to-end software pipeline for Behavior Learning:

1. Synthetic caregiver/child isolation
2. Real `POST /api/behavior-events` ingestion
3. Persistence of verification-tagged ABC events
4. Synchronous recommendation pipeline (`loadBehaviorRecommendations`)
5. Deterministic pattern + intervention (`A_B_HIGH_CORRELATION` → `PRE_TRANSITION_VISUAL_SCHEDULE`)
6. Ordinary path **excludes** `blm-verify` events
7. Unauthorized write/read denied
8. Cleanup of synthetic behavior data

## What it does **not** prove

- Clinical appropriateness or real-world efficacy
- Live Prometheus/Grafana deltas (reports **DEGRADED** unless `--require-metrics`, then **FAIL**)
- Worker/queue processing (architecture is synchronous; `--require-worker` **FAIL**s)
- OS-level / production multi-tenant deployment health

## Isolation

Verification ABC events must include context tags:

- `blm-verify`
- `blm-verify:<runId>`

These are:

- Stripped from ordinary recommendation pipeline loads
- Hidden from caregiver list responses
- Skipped for adaptive UI and crisis side-effects on ingest

Verifier-scoped loads pass `includeBlmVerification: true`.

## Commands

```bash
# Fast CI tests (in-memory)
pnpm exec vitest run server/blmVerification shared/behavior/blmVerification.test.ts

# CLI harness
pnpm verify:blm
pnpm verify:blm --scenario golden-path --json
pnpm verify:blm --all
pnpm verify:blm --keep-data   # debug only
```

Exit codes: `0` passed, `1` failed/inconclusive, `2` degraded.

## Prerequisites

- None for the default MemoryStorage harness (no Redis/Postgres/worker required).
- Optional runtime metrics: running stack + Prometheus (not required for CI).

## Status meanings

| Status | Meaning |
|---|---|
| PASSED | Direct evidence |
| FAILED | Invariant broken |
| DEGRADED | Core path OK; supporting proof (e.g. metrics) missing |
| INCONCLUSIVE | Could not run safely (e.g. production refuse) |
| SKIPPED | Not applicable |

## Adding scenarios

Extend `runBlmVerification` `scenario` union and seed logic in `server/blmVerification/runGoldenPath.ts`. Keep labels synthetic (`blm verify …`).
