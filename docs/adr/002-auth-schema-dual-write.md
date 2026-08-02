# ADR 002: Auth schema dual-write (transition window)

**Status:** Accepted  
**Date:** 2026-08-02  
**Deciders:** Architecture / Security  

## Context

Migration `035` reserved an empty `auth` schema and `auxel_auth` NOLOGIN role. Identity tables (`users`, `sessions`, `therapist_invites`, `therapist_child_links`) still live in `public`. GOVERNANCE G5 requires a dual-write/cutover RFC before extraction. This ADR authorizes a **transition window**: shadow tables in `auth`, dual-write from the monolith, while `public` remains the sole read system of record.

## Decision

1. Create mirror tables in `auth` via migration `039_auth_schema_dual_write.sql` (no `ALTER TABLE … SET SCHEMA`).
2. Ownership remains `auxel_auth`. Temporary **USAGE + DML + sequence** grants to the owner of `public.users` (monolith app role) are allowed for the dual-write window only (privilege-guard exception when the migration cites this ADR).
3. No cross-schema foreign keys. Soft integer refs for `child_id` and similar; FKs only within `auth` where both ends live there.
4. Env flag `AUTH_SCHEMA_DUAL_WRITE=true` (default off). When on, every listed write path writes `public` and `auth` in the **same transaction**.
5. **Fail-closed:** any shadow write failure aborts the whole transaction (no silent divergence).
6. Reads always use `public` during this window.
7. Password-reset tables, UUID id migration, LOGIN `auxel_auth`, and microservice extraction are **out of scope**.
8. Backfill uses an **advisory lock** by default; operators should enable dual-write around apply time and re-run the delta/backfill once dual-write is live.

## Exit criteria (close dual-write window)

All must be true before any read-flip work:

1. Dual-write enabled in production for ≥ 7 days (or N full traffic cycles).
2. Consistency checker reports zero divergence for ≥ 48 h continuously.
3. All dual-write write paths covered by tests (including `createUserWithChildAndSession` table-set).
4. No open incidents/alerts related to dual-write failures.
5. Follow-up RFC for the read-flip phase has been accepted.

Until then: keep the flag on in environments that have applied `039`; `public` remains the only read source.

## Consequences

- Blast radius: new objects in previously empty `auth`; temporary app grants on `auth` only.
- Rollback: set `AUTH_SCHEMA_DUAL_WRITE=false`; optionally `DROP TABLE` the four `auth` tables (schema/role from `035` remain).
- Maintainability: shared column factories + CI column-diff check between public and auth Drizzle defs.
- Observability: low-cardinality `auth.dual_write_attempts{table,operation,status}` plus structured logs.

## References

- [GOVERNANCE.md](../GOVERNANCE.md) G1/G4/G5/G7
- [SERVICE_BOUNDARIES.md](../SERVICE_BOUNDARIES.md)
- [SERVICE_CI.md](../SERVICE_CI.md)
- Migration: [`migrations/039_auth_schema_dual_write.sql`](../../migrations/039_auth_schema_dual_write.sql)
