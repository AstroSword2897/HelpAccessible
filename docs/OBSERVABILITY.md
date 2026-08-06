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

The Node service exports `voice.dual_write_attempts`, `voice.object_dual_write_attempts`, and `voice.object_read_fallbacks` through OTLP. Prometheus exposes them with the `auxel_` namespace and normalized underscores. Their labels are limited to fixed table, operation, and status values; child IDs and object keys are never metric labels.

It also exports `voice.usage_events` (labeled `event_type`, one of the six values in `VoiceUsageEventType`) and `voice.enrollment_attempts` (labeled `outcome`: `success` \| `failure`), incremented from the same call sites regardless of whether `VOICE_API_ENABLED` is on — these are what the "Fallback-to-browser-speech rate" and "Enrollment error rate" dashboard panels and their alerts are built from.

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

Rules in [`deploy/observability/prometheus-rules.yml`](../deploy/observability/prometheus-rules.yml); Alertmanager receiver is a local **null** sink.

Notable: **`RedisPublisherUnreachable`** — annotations state this is the **outbox publisher client**, not “Redis cluster down.”

Voice alerts cover scrape failure, request errors, slow time-to-first-audio, slower-than-real-time inference, model-operation failures, database/object dual-write failures, namespaced-key fallback reads, and (from the `voice.usage_events`/`voice.enrollment_attempts` counters above) a sustained high fallback-to-browser-speech rate or enrollment error rate. The checked-in thresholds are production starting points; tune performance thresholds against the deployed GPU class and phrase-length distribution. Dual-write failures should remain zero throughout migration soak; the fallback/enrollment rate alerts are ratio-based (15% sustained for 15m) since some baseline rate is expected in normal operation — watch them closely during the `VOICE_API_ENABLED` cutover week specifically (see docs/VOICE.md's voice-api cutover runbook).

HTTP / span-metric alert expressions may need tuning after first live scrape (OTEL HTTP metric names vary by instrumentation version).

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
