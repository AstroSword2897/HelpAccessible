# OBS-1: Block B instrumentation and log privacy

**Status:** Ticket doc (2026-10-17). **Tier A** for §2.3 (record integrity) and §2.4 (child data in logs);
Tier B for the metrics.
**Plan:** Block B "Observability additions (6A.4/6A.5), folded into the tasks above". Names and labels follow
the approved registry (`docs/observability/metric-registry.md` on `main`): in code `<area>.<object>`, no `auxel.`
prefix and no `_total`; the collector adds both.

## 1. Findings (code reading on `dev`, 2026-10-17)

| # | Finding | Status |
|---|---|---|
| 1 | No metric on the Talk ingest handlers (`POST /api/tablet/events`, `POST /api/session-logs`) | Confirmed gap |
| 2 | The outbox has a depth gauge (`outbox.queue_depth`) but no oldest-item age | Confirmed gap |
| 3 | `POST /api/learn-and-play/trials` accepts a trial carrying `routineSessionId`: it is stored and credited to the Playtime world ledger and required activities. Routine trials are fabricated skill evidence (invariant: "completing a routine never creates trials"); only the tablet's offline queue quarantines them. Behind `assertPlaytimeEnabled`, and Learn & Play is off in V1, so not reachable in V1 today | **Confirmed defect** (latent) |
| 4 | Every `/api` JSON response is logged as `response_preview`, filtered by a 14-key denylist (`server/index.ts`), so child names, Talk words and profile fields reach the logs | **Confirmed defect** (child data in logs) |
| 5 | No pino `redact` for secret paths | Confirmed gap |
| 6 | Telemetry hash key: production startup already fails without a real key (`assertTelemetryHashPolicy`, `server/index.ts`); at runtime `hashChildIdForTelemetry` falls back to a constant, non-reversible placeholder (it must not throw on the crisis path) | **Confirmed safe** for privacy; the fallback is silent |
| 7 | `migrations.pending`: the release job (B3, `scripts/release-migrate.sh`) is a one-shot process with no metrics endpoint; it prints `{"event_type":"migrations_release","pending":0,...}` | Reported by the job's structured log; no gauge (§4) |

## 2. Intended behaviour

### 2.1 Talk ingest metrics (registry row 1)
`talk.operations` (counter) and `talk.operation_duration` (histogram, **seconds**), labels `operation` ∈ {`tap`,
`support`, `log`} and `outcome` ∈ {`success`, `failure`, `rejected`}: `rejected` for a 4xx answer, `failure` for 5xx.
A tablet event is `support` when it is a learner-support request, otherwise `tap`; a session log is `log`. No
child id, word or text in any label.

### 2.2 Outbox oldest age (registry row 3)
`outbox.oldest_age` (gauge, seconds): age of the oldest unpublished outbox row, 0 when empty, read in the same
relay pass that sets `outbox.queue_depth`.

### 2.3 Routine trials are refused (registry row 6)
The trials route answers **422** `{ code: "ROUTINE_TRIAL_REFUSED" }` for any trial with `routineSessionId`,
**before** anything is recorded (world ledger, required activities, trial store). 422 is a "never resend" answer
in the outbox contract (plan §5), so a client moves it to its failed store. Each refusal adds 1 to
`quarantine.prohibited_use{consumer="trials"}`, which must stay 0 in production (an alert, not a dashboard trend).
The client consumers (`replay`) cannot report until a client beacon is approved under F0.4; documented, not built.

### 2.4 Logs carry no response content (policy §4 "Logs")
`response_preview` becomes an **allowlist**: the response's top-level field names, plus the values of a fixed set
of fields that hold no personal data (`code`, `accepted`, `deduped`, `schemaVersion`, and `message` only when the
status is 4xx/5xx and the message is the server's own). Nothing else from a response body is logged. pino `redact`
covers `req.headers.authorization`, `req.headers.cookie`, and `*.password`, `*.token`, `*.secret` paths.

### 2.5 Unkeyed hash is counted
`hashChildIdForTelemetry` keeps its non-throwing placeholder and adds 1 to `telemetry.unkeyed_hash` each time it
uses it; that counter must stay 0 (startup already refuses to boot without a key).

## 3. Responsibilities

| Unit | Responsibility |
|---|---|
| `server/observability/talkMetrics.ts` (new) | `recordTalkOperation(operation, outcome, seconds)`; fixed label sets |
| `server/routes/registerSessionTabletRoutes.ts` | Times the two handlers and records the outcome |
| `server/observability/metrics.ts` | `outbox.oldest_age` beside `outbox.queue_depth` |
| outbox relay | Supplies the oldest unpublished row's age with the depth |
| `server/routes/registerLearnAndPlayRoutes.ts` | Refuses routine trials first; counts the refusal |
| `server/observability/quarantineMetrics.ts` (new) | `recordProhibitedUse(consumer)` |
| `server/http/responseLogPreview.ts` (new) | The allowlisted preview; replaces `redactForLog` in `server/index.ts` |
| `server/log.ts` | pino `redact` paths |
| `server/observability/telemetryIds.ts` | Counts placeholder use |

## 4. Not built here (decisions or later blocks)
- A client beacon for `replay` prohibited use (F0.4).
- `migrations.pending` as a gauge: needs a long-running exporter or push gateway (Block D); the job's structured
  log is the record until then.
- The collector scrubbing processor (Block D, with the collector config).

## 5. Tests (red first)
1. Talk: a tap, a support request, a session log, a 400 and a 5xx each record one operation with the right labels;
   no label key outside {`operation`, `outcome`}.
2. Outbox: with rows 30 s and 5 s old, `outbox.oldest_age` reads about 30; empty reads 0.
3. Routine trial: 422 `ROUTINE_TRIAL_REFUSED`; nothing in the world ledger, required activities or trial list;
   `quarantine.prohibited_use{consumer="trials"}` is 1. A trial without `routineSessionId` is unchanged (control).
4. Logs: responses containing a synthetic child name, Talk words and an email are logged with none of those
   strings; the field names and `code`/`accepted` values are present; a 400's own message is kept.
5. pino `redact`: an `authorization` header and a `password` field are logged as `[Redacted]`.
6. Hash: with no key at runtime, the placeholder is returned and `telemetry.unkeyed_hash` is 1.

## 6. Evidence (2026-10-17)

| § | Test | Red on `dev` | Mutation (fails one test) |
|---|---|---|---|
| 2.1 Talk metrics | `server/routes/registerSessionTabletRoutes.talkMetrics.test.ts` (tap, support, log, 400, 500 through the real routes) | no metric | dropping the support classification counts the support request as a tap |
| 2.2 Outbox age | `server/events/outboxRelay.oldestAge.test.ts`; parity case in `server/storageParity.test.ts` on Postgres | no gauge; no storage method | choosing the newest row, in memory and in Postgres |
| 2.3 Routine trials | `server/routes/registerLearnAndPlayRoutes.routineTrial.test.ts` (422, nothing in the world ledger or trial store, counter = 1; ordinary-trial control) | **201: stored and credited** | dropping the count; dropping the guard is the red run |
| 2.4 Response preview | `server/http/responseLogPreview.test.ts` (synthetic name, Talk words, email) | **all three logged** | logging a success's message |
| 2.4 pino `redact` | `server/log.redact.test.ts` (real options via `createLogger`) | **bearer token logged** | without the one-level-down paths |
| 2.5 Unkeyed hash | `server/observability/telemetryIds.unkeyed.test.ts` | silent | dropping the count |

**Suites:**
- **This branch:** unit 4,967 pass; the only failures are the 3 Talk tests already failing on `dev`. ESLint: no new errors. System tests: 70 pass; the only failure is the `voice_enrollments` drift guard, which #246 fixes on `main`.
- **Combination** with `fix/s3-4-deletion-gaps`, `feat/block-b-deploy`, `fix/voice-1-proxy-hardening` and `feat/blm-governance`: typecheck clean; unit 5,077 pass (the same 3 Talk tests fail); **all 81 system tests pass**; storage parity 11/11 on Postgres.

**Merge note:**
- `server/index.ts` conflicts between S3-4 (`assertVoiceServicePolicy`) and B4 (`assertDatabaseTlsPolicy`); keep both.
- VOICE-1 and S3-4 conflict on two import lines and the VOICE-1 doc (see VOICE-1 §6).

**Correction:** commit `d441124`'s message says "indexed-order"; `created_at` is not indexed (comment added in `3c3a2bb`).
