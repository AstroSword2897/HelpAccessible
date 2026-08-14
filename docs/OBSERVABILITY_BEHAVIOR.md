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

Manual spans: `crisis.evaluate*` (attribute `"child.id"` — see GOVERNANCE G6), `outbox.relay.tick`.

Grafana dashboards under `deploy/observability/grafana/provisioning/dashboards/json/`:

| Dashboard | Purpose | Learning effectiveness? |
|-----------|---------|-------------------------|
| `auxel-api` | HTTP rate / 5xx / latency | No |
| `auxel-crisis` | Eval / fired / suppressed | Partial (safety only) |
| `auxel-outbox` | Queue / publish / Redis up | Indirect |
| `auxel-runtime` | Memory / event loop | No |

**Verdict:** Infrastructure observability is solid. **Behavioral learning effectiveness is not visible in Prometheus/Grafana.** Adherence, pattern confidence, ABC trends, and intervention completions are computed in-process and/or stored in Postgres, then returned via API—not emitted as time series.

## Computed but not time-series

| Signal | Code | Persisted? | Grafana? |
|--------|------|------------|----------|
| Adherence 7d | `shared/behavior/outcomes.ts` | `outcome_snapshots.adherence_7d` | No |
| Pattern confidence | pipeline / scorePatterns | API body | No |
| ABC frequency trend | `computeFrequencyTrend` | Request-time | No |
| Intervention completions | storage | DB rows | No counter |
| Pipeline latency | — | — | No span/histogram |
| Regulation / recovery | outcomes / recoveryConfidence | API | No |
| Journey gates | `journey/progression.ts` | API | No |

## Recommended future dashboard (spec only)

Do **not** implement in this phase. Backlog name: `auxel-behavior-learning.json`.

Suggested panels (after metrics exist, cardinality-safe):

1. ABC ingest rate by severity  
2. Intervention completions rate  
3. Aggregate adherence (no high-cardinality `child_id` labels without RFC)  
4. Pattern confidence histogram  
5. Behavior pipeline duration histogram  

## Ranked gaps (future metrics phase)

1. Span `behavior.pipeline.run` + histogram `auxel_behavior_pipeline_duration_ms`  
2. Counter `auxel_abc_events_total` labeled by severity  
3. Counter `auxel_intervention_completions_total`  
4. Aggregate adherence gauge (RFC for labels)  
5. Pattern confidence histogram  
6. Dashboard + alerts for (1)–(3)  

Alertmanager currently uses a **null** receiver—do not assume production paging.
