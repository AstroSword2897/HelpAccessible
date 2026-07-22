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

