# Metric registry and telemetry policy

**Status:** Approved by the owner (2026-10-15). The single list of metrics AuXel commits to. "Exists"
rows were read from `server/observability/metrics.ts` and `test/synthetics/runner/telemetry.ts`;
"proposed" rows are not implemented. Owner roles are placeholders until the owner maps them to people.

## 1. Naming

Instruments are created in code as `<area>.<object>` with a unit. The collector adds the `auxel_`
namespace (`deploy/observability/otel-collector.yaml`), and the Prometheus exporter adds `_total` to
counters and a unit suffix to histograms. So the code name carries **neither** the prefix nor `_total`.

| In code | Unit | In Prometheus |
|---|---|---|
| counter `outbox.published` (exists) | - | `auxel_outbox_published_total` |
| gauge `outbox.queue_depth` (exists) | - | `auxel_outbox_queue_depth` |
| histogram `talk.operation_duration` (proposed) | `s` | `auxel_talk_operation_duration_seconds_*` |

- New durations are histograms in seconds. Existing `*_ms` histograms are not renamed (their alerts and
  dashboards depend on them).
- One `outcome` label with a fixed set: `success`, `failure`, `timeout`, `rejected`.
- `environment` and `release` come from resource attributes (`auxel_target_info`, ADR-012), never labels.
- Queries aggregate explicitly (sum counters, `max` shared gauges), as ADR-012 requires.

## 2. Labels

Every label is a fixed, small set declared in this file.

**Forbidden label keys and values:** user, caregiver, therapist, child, session or request ids (raw or
hashed); free-form route parameters (use the route group); commit hashes; error messages; any text a
person typed or a child selected.

The machine-readable registry is [`metric-registry.json`](metric-registry.json): every metric the code creates, its
label keys, owner role and source file, and the forbidden keys and patterns. `npm run check:metric-labels` (4.4, CI)
fails when code creates a metric the JSON does not list, uses a label key not declared for it, or a forbidden key; the
collector drops the same forbidden keys at runtime (3.7, `deploy/observability/otel-collector.yaml`).

## 3. Starter registry

| # | In code | Type | Labels | Status | Source | Owner role | Decision it supports |
|---|---|---|---|---|---|---|---|
| 1 | `talk.operations`, `talk.operation_duration` (s) | counter, histogram | `operation` (tap, support, log), `outcome` | exists (OBS-1) | `POST /api/tablet/events`, `POST /api/session-logs` handlers | on-call | Talk SLO, rollback |
| 2 | `synthetic.runs`, `.pass`, `.fail`, `.duration_ms` | counters, histogram | `workflow`, `severity`, `verdict`; add `journey` (catalog ids) | exists | synthetics runner | release manager | journey gate |
| 3 | `outbox.queue_depth`; `outbox.oldest_age` (s) | gauges | none | exists (OBS-1) | outbox relay | on-call | relay backlog |
| 4 | `deletion.jobs`, `deletion.duration` (s) | counter, histogram | `state` (requested, rows_deleted, complete, pending, failed) | exists (S3-4) | account deletion | privacy owner | deletion works |
| 5 | `deletion.store_ack`; `deletion.oldest_pending` (s) | counter, gauge | `store` (object_store, redis_stream, voice_embeddings), `outcome` | exists (S3-4) | deletion + sweeper | privacy owner | every store removed it |
| 6 | `quarantine.prohibited_use` | counter | `consumer` (replay, trials, world_ledger) | exists (OBS-1) | each consumer that must skip quarantined trials | privacy owner | must stay 0 |
| 7 | `dependency.requests`, `dependency.duration` (s) | counter, histogram | `dependency` (voice, aac, inference, redis, object_store), `outcome` | proposed | service clients | on-call | degraded dependency |
| 8 | `release.gate_status_count` | gauge | `status` (Verified, Partially, Unverified, Blocked, Failed) | proposed | gate job reading `release/test-gates.json` | release manager | release readiness |

`deletion.store_ack` for `redis_stream`, `voice_embeddings` and `aac` cannot report until those deletions
exist (`docs/V1_DATA_GOVERNANCE.md` §2).

Everything in plan section 6A.4 beyond these eight waits until there is evidence it is needed.

## 4. Telemetry policy

**Content.** Telemetry never carries Talk selections or message text, voice audio or embeddings,
care-plan contents, ABC narratives or request bodies. Child ids appear only as the HMAC hash on spans
(`server/observability/telemetryIds.ts`), never in labels or log bodies.

**Logs.** Request logs use an allowlisted `response_preview`, and Pino redacts known secret paths before
the same serialized JSON is written to stdout or OpenTelemetry. Tests cover synthetic names, email,
Talk text, care-plan content, tokens, and nested personal data.

**Collector.** The `attributes/drop-forbidden-labels` processor drops forbidden keys from every metric before export.
The collector also removes local host identity, the process owner, and command arguments from every telemetry
pipeline. `deploy/observability/tests/collector-scrub.test.ts` checks both policies and runs the real collector on
the metric-label scrubber.

**Hash key.** Production startup fails if `TELEMETRY_HASH_SECRET` is absent, instead of falling back.

**Retention.** Decision needed per store. Today Tempo keeps 48 h, Loki has no retention set, and
Prometheus uses its default.

**Ownership.** Every metric and alert names an owner role (on-call, privacy owner, release manager,
security owner, BLM code owner). Mapping roles to people is an owner decision.

**Absence.** Missing data is never read as healthy. Alerts on the starter metrics include an `absent()`
rule, and dashboards show "no data" explicitly.

## 5. Evidence streams

Metrics answer "is the running system healthy now". They do not qualify a release, which is recorded in
`release/test-gates.json` (`docs/TEST_REQUIREMENTS.md`). They are not an audit trail either: deletion
transitions, authorization violations and configuration changes go to restricted Postgres audit tables.
