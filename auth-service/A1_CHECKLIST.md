# Auth-Service A1 — OpenAPI freeze checklist

Branch: `feat/auth-service-openapi` (from `main` only).

| ID | Task | Status |
|----|------|--------|
| A1.1 | `auth-service/openapi/v1.yaml` skeleton (`info`, `servers`, `securitySchemes`) | Done |
| A1.2 | `POST /login` — 200/400/401/429/500 + examples; Idempotency-Key | Done |
| A1.3 | `POST /logout` — 204/401; idempotent | Done |
| A1.4 | `POST /session/verify` — 200 claims / 401 | Done |
| A1.5 | Password reset `/request` + `/confirm`; request requires Idempotency-Key | Done |
| A1.6 | Therapist invites create/list/accept/revoke + authz notes | Done |
| A1.7 | `components.schemas.Error` — `code` + safe `message` + `requestId` | Done |
| A1.8 | Idempotency-Key + rate-limit headers documented | Done |
| A1.9 | `.spectral.yaml` + CI job (`auth-service-openapi.yml`) | Done |
| A1.10 | `openapi-diff` vs `v1.baseline.yaml` breaking-change gate | Done |
| A1.11 | Cookie + Bearer security schemes (monolith-compatible) | Done |
| A1.12 | Contract freeze tag / Architecture + Security review | Done (implementation freeze recorded below; `info.version` remains `1.0.0-draft` until a human Architecture + Security tag) |

## A1.12 implementation freeze

- Cookie name is **`auxel_session`** (matches the monolith). OpenAPI `sessionCookie.name` was corrected from `connect.sid`.
- `SessionClaims` does **not** include display `name`. The monolith enriches `req.sessionUser.name` via `storage.getUserById` after verify.
- `sessionId` is `hashSessionToken` (SHA-512/256 base64url of the raw cookie), never the raw token.

## Isolation

- `scripts/ci-auth-no-lap-import.sh` — required in Auth OpenAPI CI
- No Learn & Play imports under `auth-service/`

## Next

| ID | Task | Status |
|----|------|--------|
| A2 | Zod package (`shared/auth-service/schemas.ts`) + `contracts/http/auth/` | Done (verify + Error envelope) |
| A3 | Error taxonomy `{ code, message, requestId }` | Done for verify |
| A4 | Redis idempotency | **Deferred** — not applied to login or `POST /session/verify`. Replay-safe candidates for a later RFC: `POST /password-reset/request`, `POST /invites` (create). Requires key scope, credential-binding, cookie behavior, TTL, and concurrent replay spec before login idempotency. |
