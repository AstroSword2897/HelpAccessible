# ADR 008: AAC schema dual-write, partitioning, and retention

**Status:** Accepted  
**Date:** 2026-08-29  
**Deciders:** Architecture / Security  

## Context

`aac` schema is reserved (migration 035). Tablet events and board catalog must move off `public` behind a dual-write window, matching auth (ADR 002).

## Decision

1. **Tables** (migration `052_aac_schema_tables.sql`): `aac.boards`, `aac.tiles`, `aac.phrases`, `aac.tablet_events` (RANGE partitioned by `occurred_at`, monthly + DEFAULT), `aac.child_board_settings`. Soft-delete via `deleted_at` / `catalog_version`. No hard-delete of catalog rows.
2. **Retention:** 13 months. Drop partitions older than 13 months (v1; archive later). Documented on the migration.
3. **Dual-write** (migration `053`, flag `AAC_SCHEMA_DUAL_WRITE`): monolith writes `public.tablet_events` and shadows `aac.tablet_events` **fail-closed** (`server/storage/db/aacDualWrite.ts`). Shadow SQL runs in the **same transaction** as the primary insert. A shadow failure rolls back the tablet event (strict mirror, not best-effort). Apply `052`/`053` before enabling the flag so missing `aac` objects cannot break ingest.
4. **Invariants:** catalog checksum after seed; row-count + max(id) drift; outbox payload-hash parity (`npm run check:aac-dual-write-consistency`).
5. **LOGIN role** `auxel_aac_svc`: USAGE on `aac`; SELECT/INSERT/UPDATE on `aac.*` for the service after write cutover. During dual-write the monolith app role may DML `aac.*` when this ADR is cited (same pattern as ADR 002).
6. **`catalog_version`** is stored on every board response and every `communication_tap`.
7. **v1 features:** daily batch rematerialize (ADR 005). No outbox consumer.
8. **Account deletion** (amended 2026-10-17, migration `migrations/077_aac_child_rows_delete_grant.sql`, ticket `docs/backlog/S3-4-deletion-gaps.md`; 077 was released before it cited this ADR, so the ADR names it and `scripts/ci-privilege-guard.sh` accepts that): the monolith app role (owner of `public.child_profiles`) has USAGE on `aac` and SELECT, DELETE on `aac.tablet_events` and `aac.child_board_settings` only, so account deletion removes a child's rows in the same transaction (owner decision 2026-10-15). This grant outlives the dual-write window. No other `aac` table and no other schema gets a DELETE grant.

G5 gates apply before read-flip.

## References

- [002-auth-schema-dual-write.md](./002-auth-schema-dual-write.md)
- [005-aac-inference-confidence.md](./005-aac-inference-confidence.md)
- [GOVERNANCE.md](../GOVERNANCE.md)
