# AAC HTTP probes (Phase 3A.1)

Live unauthenticated probes. Classification:

- **A** — 401/404 / not forwarded to child-data handlers
- **B** — service response without a session, especially ingest/list for a `childId`

Probes do **not** put session AuthZ inside `aac-service`. Native `:4002` is a sidecar trust boundary.

This PR is evidence only. No product behavior change.

## Matrix

Observed `2026-09-20T02:31:42Z` (UTC) against local processes. Caddy `:443` was down at probe time (`NOT_REACHABLE`).

| Probe | Result | Class |
|-------|--------|-------|
| `GET http://127.0.0.1:4002/v1/boards` (no cookie) | `200`, 8 boards | **B** (catalog; no session) |
| `GET http://127.0.0.1:4002/v1/tablet-events` (no cookie) | `200`, `[]` | **B** |
| `POST http://127.0.0.1:4002/v1/tablet-events` `childId=99` (no cookie) | `200` `{"accepted":1,"deduped":0}` | **B child-data** |
| `GET http://127.0.0.1:4002/v1/tablet-events?childId=99` | `200`, ingested event present | **B child-data** |
| `GET/POST http://127.0.0.1:5001/api/aac/v1/*` (`AAC_VIA_SERVICE` off) | `404` `{"message":"aac-service not enabled"}` | **A** |
| `GET http://127.0.0.1:5001/api/tablet/events` (no cookie) | `401` `{"message":"Not signed in"}` | **A** |
| `https://localhost/api/aac/v1/*` | Caddy `:443` down | **NOT_REACHABLE** |

**Caddy config at probe time (E1):** `handle /api/aac/*` → `:4002` in `deploy/caddy/Caddyfile` and `Caddyfile.host`. That public path would have been **B** whenever Caddy was up.

## Follow-up (not this PR)

Sidecar ingest without a session is **B**, so later 3A slices must:

- Add `requireAuth` + `assertChildAccess` on the Node AAC proxy
- Stop Caddy skipping Node for `/api/aac/*`
- Add 401/403 tests

Do **not** expand loopback `:4002` into AAC cutover. Do not claim G1 PASS from this log.
