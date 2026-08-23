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

Voice worker metrics use the `voice_tts_` prefix and are scraped directly from the Python service. They include request/inference latency, model-operation outcomes and queue wait, cold-load state, time-to-first-audio, real-time factor, generated audio, cache outcomes, active requests, and accelerator memory. No voice text or user/enrollment identifiers are labels.

The local Prometheus job scrapes `host.docker.internal:8080`. That address reaches a host-launched worker and also reaches the optional Compose voice service through its loopback-published port, so the targets page stays meaningful in either development mode.

Spans: `outbox.relay.tick`; `crisis.evaluate` + stages `load` / `pattern_threshold` / `neglect` / `persist`; auto HTTP/Express/`pg`/`ioredis`/runtime/pino.

Prometheus scrape namespace prefix from the collector exporter is typically `auxel_` (e.g. `auxel_outbox_queue_depth`).

## Grafana dashboards (provisioned)

Under **AuXel** folder:

- **AuXel API** — throughput, errors, latency quantiles
- **AuXel Outbox / Events** — queue depth, stuck, publish rates, **Redis publisher client (outbox relay)** panel (scoped description; Phase 6 consumer lag called out)
- **AuXel Crisis** — evaluations / fired / suppressed / outcomes by trigger
- **AuXel Runtime** — memory / event loop (from runtime instrumentation when present)
- **AuXel Voice Service** — worker health, model/inference statistics, streaming latency, cache effectiveness, throughput, and resource use

Local login: `admin` / `admin` — **dev only**.

## Alerts

Rules in [`deploy/observability/prometheus-rules.yml`](../deploy/observability/prometheus-rules.yml). Alertmanager default receiver is **`ops-webhook`** → `http://127.0.0.1:9097/alert-sink` ([`deploy/observability/alertmanager.yml`](../deploy/observability/alertmanager.yml)). Replace that URL with PagerDuty, Slack, or email before a real environment. A named `null` receiver remains in the file for local mute only — do not leave it as `route.receiver` in production.

**Probes:** `GET /health` is liveness (process up, no I/O — JSON `{ status: "ok" }`, no `checks`). `GET /ready` checks Postgres when `DATABASE_URL` is set and Redis when `REDIS_URL` is set (503 if a configured check fails). Regression: `npm run verify:routes` (`server/routing.test.ts`). Page when `/ready` is 503 for 2 minutes (blackbox / uptime check; hosting-specific).

Notable: **`RedisPublisherUnreachable`** — annotations state this is the **outbox publisher client**, not “Redis cluster down.”

Voice alerts cover scrape failure, request errors, slow time-to-first-audio, slower-than-real-time inference, and model-operation failures. The checked-in thresholds are production starting points; tune them against the deployed GPU class and phrase-length distribution.

HTTP / span-metric alert expressions may need tuning after first live scrape (OTEL HTTP metric names vary by instrumentation version).

## Synthetics verify (local Grafana)

Prove Playwright metrics reach Prometheus and the **AuXel Synthetics** dashboard.

```bash
# 1. Observability stack
docker compose up -d otel-collector prometheus alertmanager grafana
# Confirm: http://127.0.0.1:4318/v1/metrics → 405
#          http://127.0.0.1:9090/targets → otel-collector UP
#          http://127.0.0.1:3001 (admin / admin)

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
