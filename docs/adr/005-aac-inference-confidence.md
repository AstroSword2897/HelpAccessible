# ADR 005: AAC inference confidence, defaults, and promotion bars

**Status:** Accepted  
**Date:** 2026-08-29  
**Deciders:** Architecture / ML / Safety  

## Context

Communication-board tile ranking will use a frequency + Markov baseline served by inference-service. A naive “max probability or min support” confidence score produces high-confidence nonsense when the distribution is flat. AAC preferences also drift, so lifetime counts go stale. Promotion from Staging → Production must be metric-driven, not just “enough rows exist.”

This ADR is the contract for later PRs. Values live in env/config, not magic numbers in application code.

## Decision

### 1. Composite confidence

Given candidate tiles and a normalized probability vector `p` over those candidates:

```
support_ratio = min(1, observed_support / INFERENCE_MIN_SUPPORT)
peakedness    = 1 - entropy(p) / log(|p|)     # 1 when one tile dominates, 0 when uniform
coverage      = fraction of candidates with any signal (count > 0 after decay)
confidence    = min(support_ratio, peakedness, coverage)
```

`observed_support` is the time-decayed tap count at the chosen backoff level (see backoff chain). Entropy is Shannon entropy in nats. If `|p| < 2`, peakedness is `1` when one candidate has all mass, else `0`.

aac-service applies ranking only when `confidence >= INFERENCE_CONFIDENCE_THRESHOLD`. Otherwise it returns deterministic catalog order (`rankingApplied: false`, `fallbackReason: "low_confidence"`).

### 2. Time decay

Counts used for unigrams, bigrams, and support are decayed:

```
decayed = raw_count * 0.5^(age_days / INFERENCE_HALF_LIFE_DAYS)
```

v1 feature path is **daily batch** rematerialization from `mlplatform.events_raw` (up to 24h staleness). Tables are designed for later incremental merge; no outbox consumer in v1.

### 3. Hierarchical backoff

Lookup order (first level with `observed_support >= INFERENCE_MIN_SUPPORT` wins):

1. `child+board`
2. `child`
3. `board`
4. `global`

The chosen level is recorded in the model artifact metadata as `backoffChain` and on each prediction as optional debug (not a Prometheus label).

### 4. Tunable defaults

| Config | Default | Notes |
|--------|---------|-------|
| `INFERENCE_HALF_LIFE_DAYS` | 90 | Exponential decay half-life |
| `INFERENCE_MIN_SUPPORT` | 5 | Minimum decayed taps for a backoff level |
| `INFERENCE_CONFIDENCE_THRESHOLD` | 0.55 | aac-service fallback gate |
| `INFERENCE_CALIBRATION_BINS` | 10 | Eval ECE buckets |
| `INFERENCE_CACHE_TTL_SECONDS` | 60 | Predict cache TTL (range 30–120) |

### 5. Promotion bars (Staging → Production)

All must pass on a held-out tap eval (`mlplatform/training/eval_tile_baseline.py`). Bars are starting points; change only via ADR amendment.

| Gate | Initial bar |
|------|-------------|
| Top-3 accuracy vs deterministic baseline | ≥ baseline + 5 percentage points |
| Top-1 accuracy vs deterministic baseline | ≥ baseline + 2 percentage points |
| Mean reciprocal rank | ≥ 0.45 |
| Expected calibration error (ECE) | < 0.12 |
| Fallback rate at `INFERENCE_CONFIDENCE_THRESHOLD` | < 40% |
| Children with ≥ `INFERENCE_MIN_SUPPORT` taps | ≥ 30% of active children in the eval window |
| Tier integrity violations | 0 |

Production promotion is also blocked until inference wiring soak (Phase 5 / PR #6). A model that fails bars registers as `disabled`; services keep deterministic order.

### 6. Privacy

`child_id_hash` is HMAC-SHA256 with a rotated secret (`TELEMETRY_HASH_SECRET` or dedicated `MLPLATFORM_HASH_SECRET`). Never put raw `child_id` in `mlplatform` rows, MLflow tags, or Prometheus labels.

## Consequences

- Eval harness and inference-service share this formula and these env names.
- Feature pipeline writes decayed counts; trainers do not re-decay raw lifetime totals.
- Operators tune thresholds without a code change; promotion bars need an ADR update.

## References

- [001-mlplatform-schema-objects.md](./001-mlplatform-schema-objects.md)
- [006-play-comm-compose-removal.md](./006-play-comm-compose-removal.md)
- [GOVERNANCE.md](../GOVERNANCE.md)
