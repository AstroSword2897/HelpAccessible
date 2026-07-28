# AuXel domain events (Redis Streams + transactional outbox)

## Architecture

```mermaid
sequenceDiagram
  participant API as Express route
  participant DB as Postgres
  participant Inline as InProcess Phase6
  participant Relay as OutboxRelay
  participant Redis as RedisStream

  API->>DB: BEGIN
  API->>DB: INSERT domain row
  API->>DB: INSERT outbox_events (event_id UNIQUE)
  API->>DB: COMMIT
  API->>Inline: adaptive and/or crisis eval async
  Note over Inline: unchanged until Phase 6

  loop every OUTBOX_RELAY_INTERVAL_MS
    Relay->>DB: claim FOR UPDATE SKIP LOCKED
    Relay->>Redis: XADD {prefix}:events json envelope
    alt success
      Relay->>DB: SET published_at
    else failure
      Relay->>DB: attempt_count++ last_error
    end
  end
```

Producers write domain rows and an `outbox_events` row in the **same Postgres transaction**. A background **outbox relay** publishes unpublished rows to Redis Streams. In-process adaptive/crisis handlers still run on the API path (dual-path) until Phase 6 stream consumers take over.

Without `REDIS_URL`, outbox rows still accumulate; the relay no-ops; domain APIs keep working.

## Frozen stream entry contract

Every entry on `{REDIS_PREFIX}:events` (default `auxel:events`) has **exactly one** field:

```text
XADD auxel:events * json "{...full envelope JSON...}"
```

Do not add parallel top-level fields (`type`, `timestamp`, …) on this stream key. A breaking entry shape requires a new stream key (e.g. `auxel:events:v2`) or a coordinated major version.

## Envelope + payloads

Shared Zod schemas live in `shared/events/schemas.ts` (also re-exported from `shared/events/index.ts`).

| `type` | Payload notes |
|--------|----------------|
| `communication_tap.logged.v1` | `speakText` (spoken phrase), `tileKind` (registry kind) — not bare `text` / `kind` |
| `behavior_event.created.v1` | `observedBehavior` maps from DB column `behavior_events.behavior` |
| `crisis.fired.v1` | `triggerType`, `severity`, `triggerPayload` |

Example:

```json
{
  "type": "behavior_event.created.v1",
  "eventId": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "occurredAt": "2026-07-22T20:00:00.000Z",
  "childId": 35,
  "payload": {
    "behaviorEventId": 12,
    "severity": "medium",
    "antecedent": "Transition to car",
    "observedBehavior": "Crying",
    "consequence": "Caregiver offered break"
  }
}
```

## Consumer contracts (required)

### Idempotency (at-least-once)

Relay semantics are **at-least-once**: Redis `XADD` can succeed and the process can crash before `published_at` is committed. On restart the same outbox row is republished → **duplicate stream entries**.

**Consumers MUST treat `envelope.eventId` as the idempotency key** and dedupe before side effects. Outbox cannot insert two rows with the same `event_id` (`UNIQUE`).

### Versioning

- Additive versions use a new `type` string (`*.v2`); never mutate a v1 JSON shape in place.
- Unknown `type`: `log.warn` and continue — do not throw out of the consumer loop.
- A consumer may handle v1 and v2 in the same process during migration.

### `$` consumer groups ≠ history

`ensureConsumerGroup` creates groups at stream tip (`$` + `MKSTREAM`). New groups **do not** see events already in Redis. Streams are a **forward bus**, not an event store. Historical rebuild = DB / outbox backfill (future), not `XREAD` from `0`.

### Invalid stream JSON

`readGroup` logs a warning and **XACKs** poison entries so the pending entry list does not grow unbounded.

## Attempt / skip / DLQ roadmap

| This release | Later |
|--------------|--------|
| `attempt_count`, `last_error` on `outbox_events` | Dedicated dead-letter table or `dead_lettered_at` |
| Claim skips rows with `attempt_count >= OUTBOX_MAX_ATTEMPTS` (default **100**) | Admin replay / purge UI |
| Gauge `outbox.stuck_count` when OTEL is enabled ([OBSERVABILITY.md](./OBSERVABILITY.md)) | Alerts on stuck growth |

### Deferred: consumer-side observability

Consumer-side event processing observability and dead-letter handling (`shared/events/consume.ts`) are **intentionally deferred** until production stream consumers are introduced (Phase 6). Schema validation failures today are acknowledged with a warning and effectively discarded — address DLQ + metrics when consumers ship.

## Claim semantics (`claimUnpublishedOutboxEvents`)

Postgres `SELECT … FOR UPDATE` only lasts for the transaction. Standing alone, that would release locks before the caller published.

**Fix:** `claimUnpublishedOutboxEvents` sets durable `claimed_at` inside the claim transaction. Later claims (and `processUnpublishedOutboxBatch`) skip rows whose `claimed_at` is still within `OUTBOX_CLAIM_LEASE_MS` (default 30s). `markOutboxPublished` / `recordOutboxPublishFailure` clear `claimed_at`.

The outbox **relay** should keep using `processUnpublishedOutboxBatch` (holds `FOR UPDATE` across publish in one transaction). Use `claimUnpublishedOutboxEvents` only when the caller will mark/fail in a separate step.

## Dual-path until Phase 6

Routes still call `applyAdaptiveEvent` / `runCrisisEvaluationForChildWithDelivery` after domain writes. Stream consumers for crisis/adaptive work are **not** in this release.

**Cutover checklist (when Phase 6 lands):** consumers must dedupe on `envelope.eventId`; new consumer groups start at `$` (no historical replay from Redis); disable or gate the in-process adaptive/crisis path so side effects are not applied twice; confirm outbox→Streams lag SLOs before cutting over.

## Relay shutdown

On `SIGTERM` / `SIGINT`, the server awaits the in-flight outbox batch (up to `OUTBOX_RELAY_SHUTDOWN_MS`, default 10s) then quits the relay Redis connection.

## Import rule (server-only)

| Import | Safe in client? |
|--------|-----------------|
| `shared/events` / `schemas` / `keys` | Yes |
| `shared/events/publish` / `consume` | **No** — ioredis / Node only |

## Configuration

```bash
REDIS_URL=redis://localhost:6379
REDIS_PREFIX=auxel
OUTBOX_RELAY_INTERVAL_MS=2000
OUTBOX_RELAY_BATCH_SIZE=50
OUTBOX_MAX_ATTEMPTS=100
OUTBOX_RELAY_SHUTDOWN_MS=10000
OUTBOX_CLAIM_LEASE_MS=30000
```

See `.env.example`.

**Where to host Redis** (dev Docker → beta Upstash → scale ElastiCache): **[REDIS.md](./REDIS.md)**.
