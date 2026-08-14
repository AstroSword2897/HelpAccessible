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
| A1.12 | Contract freeze tag / Architecture + Security review | **Pending human review** |

## Isolation

- `scripts/ci-auth-no-lap-import.sh` — required in Auth OpenAPI CI
- No Learn & Play imports under `auth-service/`

## Next (out of A1 window)

A2 Zod package, A3 error taxonomy, A4 Redis idempotency.
