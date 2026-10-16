# Observability — Behavioral Learning Assessment

**Source of truth for live metric names:** [`server/observability/metrics.ts`](../server/observability/metrics.ts). Verify against that file before describing anything as “today.” Soft dependency: `adaptive.snapshot_conflict_count` is defined there now (Prometheus export typically `auxel_adaptive_snapshot_conflict_count_total` after collector namespace). If a parallel PR renames or removes it, update this document in the same merge train—do not write aspirational “today” language.

Related: [BEHAVIORAL_LEARNING.md](./BEHAVIORAL_LEARNING.md), [OBSERVABILITY.md](./OBSERVABILITY.md), [GOVERNANCE.md](./GOVERNANCE.md) §G6 (metrics, logs, **traces**).

## What exists today (time-series)

| OTEL instrument | Typical Prometheus name | Purpose |
|-----------------|-------------------------|---------|
| `outbox.batches` | `auxel_outbox_batches_total` | Relay ticks |
| `outbox.published` / `outbox.failures` | `*_total` | Publish success / fail |
| `outbox.tick_duration_ms` / `poll` / `publish` / `insert` | histograms | Relay latency |
| `outbox.queue_depth` / `outbox.stuck_count` | gauges | Backlog health |
| `redis.publisher_up` | gauge | Outbox Redis PING |
| `crisis.evaluations` / `fired` / `suppressed` / `outcomes` | counters | Crisis path |
| `adaptive.snapshot_conflict_count` | counter | Adaptive unique conflicts |
| `adaptive.events_inserted` | counter | V2 narrow adaptive_events inserts |
| `adaptive.snapshots_written` | counter | Legacy snapshot writes |
| `session_logs.creates` / `session_logs.payload_filled` | counters | Payload fill ratio = filled/creates |
| `voice.tts_failed` / `voice.tts_fallback_used` | counters | TTS ops alerts (see [runbooks/tts-failure-alerts.md](./runbooks/tts-failure-alerts.md)) |
| HTTP + Node runtime | auto-instrumentation | API / process health |

Manual spans: `crisis.evaluate*` (attribute `"child.id"` — see GOVERNANCE G6), `outbox.relay.tick`, `behavior.pipeline.run`.

Grafana dashboards under `deploy/observability/grafana/provisioning/dashboards/json/`:

| Dashboard | Purpose | Learning effectiveness? |
|-----------|---------|-------------------------|
| `auxel-api` | HTTP rate / 5xx / latency | No |
| `auxel-crisis` | Eval / fired / suppressed | Partial (safety only) |
| `auxel-behavior` | Pipeline cache / duration / truncation / ABC / apply | Partial (ops, not clinical outcomes) |
| `auxel-outbox` | Queue / publish / Redis up | Indirect |
| `auxel-runtime` | Memory / event loop | No |

**Verdict:** Infrastructure observability is solid. Behavioral pipeline **compute, cache, truncation, ABC ingest, intervention completion, and apply** counters now exist in `metrics.ts` and Grafana `auxel-behavior`. Adherence, pattern confidence, and per-child trends remain API/Postgres — not time series (cardinality).

## What exists today — behavioral pipeline (added)

| OTEL instrument | Typical Prometheus name | Purpose |
|-----------------|-------------------------|---------|
| `behavior.pipeline.runs` / `errors` / `duration_ms` | `auxel_behavior_pipeline_*` | Cache-miss compute |
| `behavior.pipeline.cache_hit` / `cache_miss` | `*_cache_hit_total` / `*_cache_miss_total` | Soft Redis cache |
| `behavior.pipeline.events_truncated` | `*_events_truncated_total` | Cap hit |
| `behavior.abc.created` | `auxel_behavior_abc_created_total` | ABC ingest (label `severity`) |
| `behavior.intervention.completed` | `*_intervention_completed_total` | Completions |
| `behavior.apply.total` / `duplicate` | `auxel_behavior_apply_total` / `*_duplicate_total` | Apply + 409 |
| `behavior.loader.shadow.*` | `*_shadow_*_diff_count_total` | Shadow vs legacy |
| `behavior.cache.redis_unavailable` | `*_redis_unavailable_total` | Cache Redis errors |
| `crisis.eval.truncated_input` | `auxel_crisis_eval_truncated_input_total` | Crisis on truncated recs |

Grafana: `deploy/observability/grafana/provisioning/dashboards/json/auxel-behavior.json`. Alerts: `auxel.behavior` in `prometheus-rules.yml`. Triage: [runbooks/behavior-pipeline-alerts.md](./runbooks/behavior-pipeline-alerts.md).

Manual span: `behavior.pipeline.run` (attributes `child.id`, `window_days`, `cache_hit`, `events_truncated`).

## Computed but not time-series

| Signal | Code | Persisted? | Grafana? |
|--------|------|------------|----------|
| Adherence 7d | `shared/behavior/outcomes.ts` | `outcome_snapshots.adherence_7d` | No (cardinality) |
| Pattern confidence | pipeline / scorePatterns | API body | No |
| ABC frequency trend | `computeFrequencyTrend` | Request-time | No |
| Regulation / recovery | outcomes / recoveryConfidence | API | No |
| Journey gates | `journey/progression.ts` | API | No |

## Remaining gaps

1. Aggregate adherence gauge (RFC for labels)  
2. Pattern confidence histogram  
3. Clinical-effectiveness dashboard `auxel-behavior-learning.json` (not ops pipeline)

Production paging is configured in `deploy/observability/alertmanager.prod.yml` (PagerDuty for `critical`, Slack for `warning`, secrets read from files), and `npm run check:alertmanager-receiver` fails CI if it regresses to a placeholder. `alertmanager.yml` is the local file and does not page. No deployment is known to mount the production file yet, so do not assume paging works until an alert has been fired in staging and reached its owner. See [runbooks/behavior-pipeline-alerts.md](./runbooks/behavior-pipeline-alerts.md).
