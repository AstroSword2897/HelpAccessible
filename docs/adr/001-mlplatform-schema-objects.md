# ADR 001: Objects in the `mlplatform` schema (scaffold)

**Status:** Accepted  
**Date:** 2026-07-29  
**Deciders:** Architecture / Security  

## Context

Migration `035` reserved an empty `mlplatform` schema and `auxel_mlplatform` NOLOGIN role. GOVERNANCE G1 requires an RFC before creating objects in reserved schemas. AuXel already publishes domain events to Redis Streams (`auxel:events`) via the transactional outbox ([EVENTS.md](../EVENTS.md)). Offline training and future model experiments need an immutable event warehouse and feature metadata **without** extracting a microservice or granting the app `DATABASE_URL` role access to `mlplatform`.

## Decision

1. Create scaffold tables in `mlplatform` via migrations `036`–`038` (events, feature values, metadata / dataset versions).
2. Ownership remains `auxel_mlplatform` (NOLOGIN). **No** grants to the monolith app role. **No** cross-schema foreign keys. **No** `ALTER TABLE … SET SCHEMA`.
3. Ingest path (when enabled manually): consume `{REDIS_PREFIX}:events` (default `auxel:events`), single field `json`, map Auxel envelopes into `events_raw`. Not started by the Node process or default Compose.
4. Storage design locks (see [ML_PLATFORM.md](../ML_PLATFORM.md)):
   - `event_id TEXT` (opaque; UUID validated at Auxel producer, not as a DB type).
   - Effectively-once via unique `event_id` gate + single transaction, then Redis ACK.
   - RANGE partitions on event/feature timestamps **plus** a DEFAULT partition.
   - Table name `feature_values_raw` (not `features_raw`).
   - `dataset_versions` + lineage stubs for Data → Features → Dataset → Model.
5. Column classification: `entity_id` sensitive; `payload` potentially PII/PHI; feature values derived sensitive (behavioral health).

## Postgres uniqueness + partitioning

PostgreSQL unique/primary-key constraints on partitioned tables **must include the partition key**. Therefore `events_raw` uses `PRIMARY KEY (event_id, event_timestamp)` and a non-partitioned `event_id_registry (event_id TEXT PRIMARY KEY)` as the **correctness** gate for `ON CONFLICT (event_id) DO NOTHING` inside the same transaction as the warehouse insert. `event_dedup_log` is audit-only (occurrence counts), not correctness.

## Consequences

- Blast radius: new objects only inside empty `mlplatform`; monolith and `public` tables unchanged.
- Rollback: `DROP TABLE` / drop partitions in `mlplatform` (superuser); schema and role from `035` remain.
- Contract impact: none on Auxel event Zod schemas; Python adapter must track `shared/events/schemas.ts` via compatibility tests.
- Follow-ups (out of scope): live prod consumer, pg_partman, online feature store, MLflow server, full DB bootstrap SQL.

## References

- [ML_PLATFORM.md](../ML_PLATFORM.md)
- [GOVERNANCE.md](../GOVERNANCE.md) G1/G2/G4
- [SERVICE_BOUNDARIES.md](../SERVICE_BOUNDARIES.md)
- [EVENTS.md](../EVENTS.md)
