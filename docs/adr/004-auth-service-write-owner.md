# ADR 004: Auth-service session write-owner cutover (follow-up)

**Status:** Proposed  
**Date:** 2026-08-28  
**Deciders:** Architecture / Security (not yet accepted)

This record defines the **next** extraction step after verify-via-service is soaked. **Do not implement write-owner transfer in the initial tickets.** Phases 0–3 keep the monolith as the sole session write owner.

## Context

After `AUTH_VERIFY_VIA_SERVICE` is on in production for a 7-day soak, and [ADR 002](./002-auth-schema-dual-write.md) exit criteria remain green, auth-service can become the owner of session **create** and **delete**. Until then, a second write path is forbidden.

## Decision (to accept later)

1. **Write owner:** auth-service owns `createSession` / `deleteSession` / `deleteSessionsForUser` in Redis (when `REDIS_URL` is set) or `auth.sessions` (when not).
2. **Cookie issuer:** decide among (a) monolith still sets `auxel_session` after calling auth-service, (b) auth-service `Set-Cookie` forwarded by the monolith BFF, (c) edge terminates cookies. Client cookie name remains `auxel_session` unless a breaking-change RFC says otherwise.
3. **Public-session decommissioning:** stop dual-writing `public.sessions`; run a reconciliation job; then drop monolith inserts. Requires ADR-002 window closed (7-day dual-write + 48h zero divergence + accepted read-flip RFC).
4. **Transaction strategy:** login/logout/invite-accept must not split identity writes across two uncoordinated databases without an explicit saga or single-writer rule.
5. **Rollback:** revert write owner to the monolith; keep verify-via-service flag independent so reads can stay on auth-service while writes roll back.

## Acceptance criteria (when implemented)

- Login, logout, and therapist invite-accept E2E with `auxel_session`
- Dual-write consistency checker zero divergence for 48h before dropping `public.sessions` writes
- Observability: session create/delete metrics on auth-service (`service.name=auth-service`)
- No silent dual writers (CI grep / privilege-guard)
- Runbook: disable new writes on auth-service and re-enable monolith `sessionStore` create/delete

## Out of scope here

- Signup remaining on the monolith
- Password-reset table move off `public`
- Child-scoped authorization

## References

- [003-auth-service-verify-reader.md](./003-auth-service-verify-reader.md)
- [002-auth-schema-dual-write.md](./002-auth-schema-dual-write.md)
