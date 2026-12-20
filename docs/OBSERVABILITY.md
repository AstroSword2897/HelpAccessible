# Observability (OpenTelemetry) + local HTTPS

AuXel exports **traces**, **metrics**, and **logs** to an OpenTelemetry Collector when enabled. Local Compose brings up Collector → Prometheus + Tempo + Loki + Grafana (+ Alertmanager), plus **Caddy** as the TLS edge.

Instrumentation is **opt-in** and **fail-open**: missing or unreachable exporters must not crash the API.

## Enable telemetry

```bash
# docker compose up -d   # redis, caddy, otel-collector, prometheus, tempo, loki, grafana, alertmanager

# .env
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
OTEL_SERVICE_NAME=auxel
# OTEL_SDK_DISABLED=1   # force off even if endpoint is set
# LOG_LEVEL=info
```

Dev preload: `tsx --import ./server/instrumentation.ts …`  
Prod preload: `node --import ./dist/instrumentation.cjs …` (built as a separate esbuild entry).

Without `OTEL_EXPORTER_OTLP_ENDPOINT`, the SDK does not start. **JSON logs still go to stdout** (pino).

## Structured logging (stdout + OTLP → Loki)

- Logger: **pino** JSON on stdout ([`server/log.ts`](../server/log.ts)).
- Correlation fields (when present): `trace_id`, `span_id`, `request_id`, `correlation_id`, `event_type`, `service`, `level`, `timestamp`.
- **Data minimization:** in `NODE_ENV=production`, `user_id` / `session_id` are **omitted** from log mixins unless `LOG_INCLUDE_SESSION_CORRELATION=1`. When enabled, `session_id` is a full **SHA-512/256** base64url digest of the cookie (never truncated, never the raw token).
- Request middleware ([`server/requestContext.ts`](../server/requestContext.ts)) sets `X-Request-ID` (UUIDv7 when generated; client values accepted only if they match `^[A-Za-z0-9_-]{8,128}$`); session middleware may attach `user_id` / hashed `session_id` to ALS for opt-in logging.

**Log shipping path (when OTEL is on):**

```text
Pino → @opentelemetry/instrumentation-pino → OTLP logs → Collector → Loki
```

**Not used:** Promtail, `LOG_FILE`, or dual-write to a rotated file. One export path into Loki.

## Transport policy (HTTPS public, private Node)

**Public system = HTTPS.** Browsers, cookies, and email links use `PUBLIC_APP_URL=https://…`.

**Private hop = HTTP.** Caddy / ALB terminates TLS and proxies to Node on loopback/VPC. That internal cleartext hop is *not* the product URL — do not open `http://localhost:3000` as the app.

[`server/security/transportPolicy.ts`](../server/security/transportPolicy.ts) refuses boot when `PUBLIC_APP_URL` is not `https://` (dev escape: `ALLOW_INSECURE_PUBLIC_URL=1` only; never in production).

```bash
docker compose up -d caddy
# .env
PUBLIC_APP_URL=https://localhost
```

| URL | Role |
|-----|------|
| `https://localhost` / `https://auxel.localhost` | **Public** app (use this) |
| `https://grafana.localhost` | Grafana UI via Caddy |
| `http://127.0.0.1:3000` | Private Node bind (Caddy → here; not for browsers) |

## Ports

Observability and Redis publish to **`127.0.0.1` only** (not the LAN). Caddy `80`/`443` remain on all interfaces for local browser TLS.

| Service | Host binding |
|---------|--------------|
| Caddy HTTPS / HTTP redirect | `*:443` / `*:80` |
| AuXel | `3000` (prod bind `127.0.0.1` by default) |
| Grafana | `127.0.0.1:3001` |
| Prometheus | `127.0.0.1:9090` |
| Alertmanager | `127.0.0.1:9093` |
| Tempo | `127.0.0.1:3200` |
| Loki | `127.0.0.1:3100` |
| OTLP (collector) | `127.0.0.1:4317` / `4318` |
| Redis | `127.0.0.1:6379` |

## Metrics (manual)

| Name | Type | Meaning |
|------|------|---------|
| `outbox.batches` / `outbox.published` / `outbox.failures` | counters | Relay batch outcomes |
| `outbox.tick_duration_ms` / `outbox.poll_duration_ms` / `outbox.publish_duration_ms` / `outbox.insert_duration_ms` | histograms | Relay / insert latency |
| `outbox.stuck_count` | gauge | Unpublished + `attempt_count >= maxAttempts` |
| `outbox.queue_depth` | gauge | Unpublished + still eligible (`attempt_count < maxAttempts`) |
| `redis.publisher_up` | gauge | **Outbox relay client** PING health (0/1) — **not** cluster-wide Redis |
| `redis.publish_duration_ms` | histogram | XADD latency |
| `crisis.evaluations` / `crisis.fired` / `crisis.suppressed` | counters | Aggregate crisis outcomes |
| `crisis.outcomes` | counter | Labeled `trigger_type` + `outcome` (`fired` \| `suppressed` \| `none`) |
| `adaptive.snapshot_conflict_count` | counter | Adaptive unique/conflict failures |
| `auth.dual_write_attempts` | counter | Dual-write shadow attempts (`table`, `operation`, `status`) |
| `auth.verify_via_service_total` | counter | Session verify via auth-service (`result`: `success` \| `unauthorized` \| `upstream_timeout` \| `upstream_error` \| `contract_mismatch`) |
| `auth.verify_via_service_duration_seconds` | histogram | Auth-service verify round-trip latency |

Voice worker metrics use the `voice_tts_` prefix and are scraped directly from the Python service. They include request/inference latency, model-operation outcomes and queue wait, cold-load state, time-to-first-audio, real-time factor, generated audio, cache outcomes, active requests, and accelerator memory. No voice text or user/enrollment identifiers are labels.

The local Prometheus job scrapes `host.docker.internal:8080`. That address reaches a host-launched worker and also reaches the optional Compose voice service through its loopback-published port, so the targets page stays meaningful in either development mode.

Spans: `outbox.relay.tick`; `crisis.evaluate` + stages `load` / `pattern_threshold` / `neglect` / `persist`; auto HTTP/Express/`pg`/`ioredis`/runtime/pino.

Prometheus scrape namespace prefix from the collector exporter is typically `auxel_` (e.g. `auxel_outbox_queue_depth`).

## Trace privacy: query strings on incoming requests

Some links put sensitive values in the URL. The server receives them when the page loads:

| Parameter | Where it comes from |
|---|---|
| `token` | Therapist invite link (`/dashboard/therapist/accept?token=…`) |
| `email` | Password-reset email link (`/forgot-password?email=…`) |
| `returnTo` | After sign-in redirect; can carry the invite link and its token |
| `data` | `/play/routine?data=…`: a child's routine payload, on reload |

The HTTP instrumentation writes every incoming request's query string into the server span's `url.query`. Up to
`@opentelemetry/instrumentation-http` 0.221 it did so unredacted (GHSA-3v2p-hm54-8qcq). From 0.222,
`redactedQueryParamsServer` replaces each listed parameter's value with `REDACTED`.

- **Configuration:** `server/observability/httpTracePrivacy.ts` lists the parameters above plus the library's own
  defaults (cloud signature parameters). The option **replaces** the defaults, so they are repeated. Matching is by
  exact, case-sensitive name.
- **Rule:** a new link that puts a token, an email, a child's data or any credential in a query string must add its
  parameter here in the same change. Prefer not to put such values in URLs at all.
- **Test:** `server/observability/httpTracePrivacy.test.ts` runs the real instrumentation against a local server and
  checks the exported span.
- **Version line:** auto-instrumentations 0.81 with SDK 0.223 and core 2.12, which works on Node 20. The 0.84 / 0.302
  line needs Node 22.15 or newer, which CI must adopt first.

## Instance identity and query rules

Every app process describes itself with these resource attributes (`otelResourceAttributes` in
[`server/instrumentation.ts`](../server/instrumentation.ts)):

| Attribute | Value | Where it shows in Prometheus |
|---|---|---|
| `service.name` | `OTEL_SERVICE_NAME`, else `auxel` | `exported_job` on every series |
| `service.instance.id` | `OTEL_SERVICE_INSTANCE_ID` if the deployment sets one, else a new UUID per process start | `exported_instance` on every series |
| `deployment.environment` | `DEPLOYMENT_ENVIRONMENT`, else `NODE_ENV`, else `development` | `deployment_environment` on `auxel_target_info` |
| `service.version` | `SERVICE_VERSION`, else the build's commit SHA (the `release` in `/health`), `dev` from source | `service_version` on `auxel_target_info` |

The collector exposes `job` and `instance`. Prometheus renames them `exported_job` / `exported_instance`
because the `otel-collector` scrape job keeps its own `job` and `instance`. There is one SDK per process,
even though the production build bundles the instrumentation module twice, and it is flushed on SIGTERM.

**Why the instance label matters.** Without it, two processes produce identical series. The collector keeps
whichever data point arrived last, so the value it exposes flips between processes. In a local repro
(otelcol-contrib 0.114.0, Prometheus 3.15, two processes counting 1/s and 5/s), Prometheus stored one
process only: a smooth series reporting 1.0/s for a true 6.0/s, with no counter resets to give it away.
With per-process ids the same repro reports 1.0 + 5.0 = 6.0/s.

**Query rules for `auxel_*` metrics.** Each rule gives the same result with one instance as with many.

- **Counters** (rates, increases): aggregate before comparing, `sum(rate(x[5m])) > t`. A threshold is meant for
  the whole app, not for each instance.
- **Histograms:** `histogram_quantile(q, sum by (le) (rate(x_bucket[5m])))`. Averages divide sums:
  `sum(rate(x_sum[5m])) / sum(rate(x_count[5m]))`.
- **Gauges every instance reports for the same shared thing** (`outbox.queue_depth`, `outbox.stuck_count`
  read the shared outbox table): `max(...)`. `sum` would multiply the value by the number of instances.
- **Per-process health** (`redis.publisher_up`, event-loop delay and utilization, relay liveness):
  `... by (exported_instance)`, so one bad process stays visible and alerts name it.
- **Joining an aggregate with `and`/`or`:** use `on()` (or `on (exported_instance)`). A plain `and`
  between a labelled series and an unlabelled `sum()` matches nothing. `CrisisEvaluationsSilent` could
  never fire for that reason before it was fixed.
- **A counter that may not exist yet:** `(sum(increase(x[w])) or on() vector(0))`. OTel creates a series
  on its first increment, so "never happened" and "absent" look the same.

`deploy/observability/tests/instance-aggregation-rules.test.yml` checks every rewritten alert with two instances.

**Dashboard queries are checked in CI** (`scripts/ci-dashboard-queries.mjs`, the `dashboards` job of the
observability-rules workflow). Every panel query must:
- parse;
- read only metrics the pipeline exports;
- use only labels those metrics have, with each `{{legend}}` label surviving the aggregation.

The catalog of exported names is built from `server/observability/metrics.ts`, the synthetics runner and
`voice-service/metrics.py`, translated the way the collector does it:
- `behavior.apply.total` → `auxel_behavior_apply_total`, never `_total_total`;
- `outbox.poll_duration_ms` (ms) → `auxel_outbox_poll_duration_ms_milliseconds`.

When you add an instrument, its panels are checked against its real attribute keys. When you add an
auto-instrumented or infrastructure metric to a dashboard, add it to the validator's `FIXED` list after
checking its exported name on a collector.

**Series cost.** Each process start adds a fresh set of series, about 175 for an idle app process in the
local repro. The collector drops a stopped instance's series 5 minutes after its last export (the
exporter's default `metric_expiration`, observed in the repro). Prometheus keeps them in its head block
for a few hours. A deployment that sets a stable `OTEL_SERVICE_INSTANCE_ID` (for example the pod name)
avoids the per-restart growth.

**Detected resource attributes.** The SDK's default detectors (env, process, host) also put `host.name`,
`host.id`, `process.pid` and `process.command.args` on `auxel_target_info`. In production the command
line is `node --import ./dist/instrumentation.cjs dist/index.cjs`. Configuration comes from the
environment, not arguments.

## Grafana dashboards (provisioned)

Under **AuXel** folder:

- **AuXel Overview** — collector health, HTTP rate, traces ingested, Redis publisher, domain counters
- **AuXel API** — throughput, 5xx, latency quantiles, method/status (PromQL uses `auxel_http_server_request_duration_seconds_*`)
- **AuXel Outbox / Events** — queue depth, stuck, publish rates, **Redis publisher client (outbox relay)** panel (scoped description; Phase 6 consumer lag called out)
- **AuXel Crisis** — evaluations / fired / suppressed / outcomes by trigger
- **AuXel Runtime** — V8 heap / event loop (from runtime instrumentation when present)
- **AuXel Synthetics** — Playwright catalog pass rate, duration, failures by workflow
- **AuXel Behavior Pipeline** — cache, duration, ABC/apply, truncation
- **AuXel Voice Service** — worker health, model/inference statistics, streaming latency, cache effectiveness, throughput, and resource use

Local login: `admin` / `admin` — **dev only**.

## Alerts

Rules in [`deploy/observability/prometheus-rules.yml`](../deploy/observability/prometheus-rules.yml).

**Two Alertmanager configs.** [`alertmanager.yml`](../deploy/observability/alertmanager.yml) is **local only** — it routes to a loopback `local-sink` so `docker compose` needs no secrets. [`alertmanager.prod.yml`](../deploy/observability/alertmanager.prod.yml) is what real environments mount: `severity: critical` → PagerDuty, everything else → Slack, with criticals mirrored to Slack and a warning-inhibit rule. Secrets are read from files so nothing lands in git:

```
/etc/alertmanager/secrets/pagerduty_routing_key
/etc/alertmanager/secrets/slack_api_url
```

Alertmanager refuses to start when a referenced `*_file` is missing — a deploy with no real destination fails loudly instead of silently dropping pages. `npm run check:alertmanager-receiver` (part of `check:instructional-all`, so it runs in the required **instructional-safety** CI job) fails the build if the production config regresses to a loopback, placeholder, or `null` receiver, or loses its critical route.

**Probes:** `GET /health` is liveness (process up, no I/O — JSON `{ status: "ok", release }`, where `release` is the build's commit SHA; no `checks`). `GET /ready` checks Postgres when `DATABASE_URL` is set and Redis when `REDIS_URL` is set (503 if a configured check fails). Regression: `npm run verify:routes` (`server/routing.test.ts`).

Both probes are now wired into deploy config, not only documented:

| Probe | Wired at | Why there |
|-------|----------|-----------|
| `/health` | `docker-compose.yml` app `healthcheck` | Liveness; no I/O, so a Postgres blip cannot mark the container unhealthy and stall dependents |
| `/ready` | `deploy/caddy/Caddyfile` + `Caddyfile.host` `reverse_proxy health_uri` | Edge stops routing to an instance whose dependencies are down — 502 at the edge instead of 500 from every API call |

Do not swap them. A hosting-level blackbox check on `/ready` (503 for 2 minutes) is still worth adding where the platform supports it.

**Engine alerts.** `auxel.adaptive` and `auxel.instructional` groups cover the highest-stakes silent failures:

| Alert | Severity | Catches |
|-------|----------|---------|
| `CrisisEvaluationsSilent` | critical | Crisis engine not evaluating for 6h despite API traffic — a silent engine is indistinguishable from "no crises" |
| `AuxelAppMetricsAbsent` | warning | Collector is up but AuXel domain counters never scraped. Can flap briefly on collector restart; persistent firing past 15m is a real misconfiguration (set `OTEL_EXPORTER_OTLP_ENDPOINT`). Domain criticals assume OTEL is enabled; this warning is the detector. |
| `AdaptiveReducerStalled` | critical | Adaptive events ingested but no snapshot written; tablet UI contract frozen stale |
| `AdaptiveSnapshotConflicts` | warning | Concurrent flushes bypassing `pg_advisory_xact_lock(childId)` |
| `InstructionalSafetyCriticalApplied` / `...HaltActive` | critical | Safety-critical commit or halt engaged |
| `InstructionalAdverseLandscapeFlip` | critical | Applied landscape reversed after adverse outcome check |
| `InstructionalTalkInvariantReject` / `InstructionalChoiceFloorReject` | warning | Invariants holding, but a caller keeps generating forbidden candidates |

Play-comm 409s and `SafetyPolicyViolation` are **not** alertable yet — those handlers `catch { 500 }` with no metric, so instrumentation has to land before a rule can exist.

Notable: **`RedisPublisherUnreachable`** — annotations state this is the **outbox publisher client**, not “Redis cluster down.”

Voice alerts cover scrape failure, request errors, slow time-to-first-audio, slower-than-real-time inference, and model-operation failures. The checked-in thresholds are production starting points; tune them against the deployed GPU class and phrase-length distribution.

HTTP alerts and the API dashboard use the collector-prefixed OTEL HTTP histogram `auxel_http_server_request_duration_seconds_*` with `http_response_status_code`. Latency rules compare seconds (P95 > 2s).

## Synthetics verify (local Grafana)

Prove Playwright metrics reach Prometheus and the **AuXel Synthetics** dashboard.

```bash
# 1. Observability stack (set GRAFANA_ADMIN_PASSWORD in .env first — there is no default password)
docker compose up -d otel-collector prometheus alertmanager grafana
# Confirm: http://127.0.0.1:4318/v1/metrics → 405
#          http://127.0.0.1:9090/targets → otel-collector UP
#          http://127.0.0.1:3001 (admin / $GRAFANA_ADMIN_PASSWORD)

# 2. Runner env (with app at https://localhost and SYNTHETICS_ENABLED on the server)
export NODE_EXTRA_CA_CERTS="$HOME/Library/Application Support/Caddy/pki/authorities/local/root.crt"
export SYNTHETICS_BASE_URL=https://localhost
export SYNTHETICS_SHARED_SECRET=local-synthetics-secret-16
export SYNTHETICS_PASSWORD='SyntheticPass12!'
export OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318
export OTEL_SERVICE_NAME=auxel-synthetics
export SYNTHETICS_SCHEDULE=every_15m

# 3. Green catalog → metrics
npm run test:synthetics

# 4. PromQL / Grafana panels (folder AuXel → AuXel Synthetics)
#    sum(auxel_synthetic_runs_total) >= 3
#    sum(auxel_synthetic_pass_total) / sum(auxel_synthetic_runs_total) ≈ 1
#    histogram metric name includes OTEL unit: auxel_synthetic_duration_ms_milliseconds_*

# 5. Force critical FAIL series (alert probe) then watch Prometheus Alerts
npx tsx test/synthetics/runner/emitFailProbe.ts
# Expect SyntheticCriticalWorkflowFailing → pending → firing (for: 1m)
# Alertmanager: http://127.0.0.1:9093
```

Notes:

- Ephemeral Playwright processes export **delta** metrics; Prometheus panels prefer **absolute** counter ratios for pass/runs (see dashboard JSON).
- Histogram series are named `auxel_synthetic_duration_ms_milliseconds_*` (unit suffix from the OTEL SDK).
- `fail` counters carry `severity` so `SyntheticCriticalWorkflowFailing` can match `severity="critical"`.

## Privacy & SQL scrubbing

- `pg` auto-instrumentation: `enhancedDatabaseReporting: false` — no SQL binds.
- Do not log PII (emails, OTP, speak text) into attributes or log bodies.
  - **Known gap (2026-10-15):** every `/api` request log carries a `response_preview` of the JSON body
    (`server/index.ts`). It is filtered by a 14-key denylist (`SENSITIVE_LOG_KEYS`: passwords, tokens,
    OTP, cookies, ABC fields, `notes`), so other fields such as names, emails and Talk text can still be
    logged. The planned fix is an allowlist of logged fields plus pino `redact`, with tests that push
    synthetic names and AAC text through and fail if any appears (`docs/observability/metric-registry.md`,
    telemetry policy).
- Metric labels never carry user, caregiver, therapist, child, session or request ids, free-form route
  parameters, commit hashes or error messages (`docs/observability/metric-registry.md`).
- Crisis `crisis.evaluate*` spans set `"child.id_hash"` only (never raw `"child.id"`). Hash secret: `TELEMETRY_HASH_SECRET` or fallback `SESSION_SECRET`.
- Even hashed correlation + severity + time can be sensitive — restrict Grafana/Tempo/Loki access.

## Grafana access control

| Environment | Expectation |
|-------------|-------------|
| **Local Compose** | Default `admin` / `admin` — never expose publicly |
| **Production** | SSO/VPN, least privilege; no anonymous admin |

## Deferred (not omitted)

- Consumer-side observability / DLQ / **consumer lag** (`shared/events/consume.ts`) — Phase 6
- Infra-wide Redis/DB exporters (separate from `redis.publisher_up`)

## Graceful degradation

If the OTLP endpoint is unset, disabled, or unreachable:

- HTTP APIs continue to succeed
- JSON logs still print to stdout
- Process does not hang on startup (exporter timeouts ~5s)

## Related

- [EVENTS.md](./EVENTS.md) — outbox / Streams
- [REDIS.md](./REDIS.md) — Redis hosting
- [OBSERVABILITY_BEHAVIOR.md](./OBSERVABILITY_BEHAVIOR.md) — behavioral learning metrics gaps vs infrastructure dashboards
- [GOVERNANCE.md](./GOVERNANCE.md) §G6 — metrics, logs, and Tempo span attributes
- Compose: `docker-compose.yml`, configs under `deploy/observability/`, `deploy/caddy/`
