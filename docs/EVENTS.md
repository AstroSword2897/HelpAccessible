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
