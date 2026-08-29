# ADR 003: Auth-service verify-only reader of schema `auth`

**Status:** Accepted  
**Date:** 2026-08-28  
**Deciders:** Architecture / Security  

## Context

[ADR 002](./002-auth-schema-dual-write.md) keeps the monolith as the identity write owner and states that **reads always use `public`** during the dual-write window. Session verification is being extracted into `auth-service` (`POST /v1/session/verify`) so other processes can stop reading `public.sessions` directly. Redis-backed sessions never write a row in `public` or `auth`; database-backed sessions are dual-written into `auth.sessions` when `AUTH_SCHEMA_DUAL_WRITE=true`.

ADR 002 §6 would otherwise forbid auth-service from reading `auth.sessions`. A bounded exception is required so verify can use the reserved schema without flipping monolith reads off `public`.

## Decision

1. **auth-service may SELECT** `auth.users` and `auth.sessions` solely to implement `POST /v1/session/verify` when `REDIS_URL` is unset.
2. When `REDIS_URL` is set, verification uses Redis only and **must not** require an `auth.sessions` or `public.sessions` row.
3. This is **not** a monolith read-flip. The monolith continues to read `public` (or Redis) for local verification while `AUTH_VERIFY_VIA_SERVICE` is off, and continues dual-write of session **writes**.
4. auth-service **must not** INSERT, UPDATE, or DELETE any identity table through Phases 0–3. The monolith remains the sole session write owner.
5. Least-privilege LOGIN role `auxel_auth_svc` is created by migration `050_auth_service_verify_reader.sql`. Password is **not** stored in git; operators set it via secrets manager. Grants:
   - `USAGE` on schema `auth`
   - `SELECT` on `auth.users`, `auth.sessions`
   - `SELECT`, `USAGE` on `auth.users_id_seq`, `auth.sessions_id_seq`
   - **no** grants on `public`, therapist tables, or other reserved schemas
6. Privilege-guard may allow those grants only when the migration cites this ADR and the grantee is `auxel_auth_svc`.

## Out of scope

- Session create/delete ownership (see [ADR 004](./004-auth-service-write-owner.md))
- Login/logout/invite HTTP extraction
- Password-reset table ownership (remains `public`)
- LOGIN password material in git
- Monolith switching general session reads to schema `auth`

## Consequences

- Blast radius: new LOGIN role + SELECT-only grants on two `auth` tables.
- Rollback: `REVOKE` the grants; `DROP ROLE auxel_auth_svc` after sessions using it are gone. Schema objects from `035`/`039` remain.
- Dual-write consistency checker and ADR-002 exit criteria are unchanged. Production enable of `AUTH_VERIFY_VIA_SERVICE` still requires 48h zero divergence.

## References

- [002-auth-schema-dual-write.md](./002-auth-schema-dual-write.md)
- [GOVERNANCE.md](../GOVERNANCE.md) G4/G5
- [SERVICE_BOUNDARIES.md](../SERVICE_BOUNDARIES.md)
- Migration: [`migrations/050_auth_service_verify_reader.sql`](../../migrations/050_auth_service_verify_reader.sql)
