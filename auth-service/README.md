# Auth Service (extraction)

**Branch base:** always from `main` — never from Learn & Play feature branches.

## Runtime (Phase 1 — verify-only)

`auth-service` is a Node process. Through Phase 3 it implements:

- `GET /health` — liveness, no I/O
- `GET /ready` — Redis PING when `REDIS_URL` is set; otherwise Postgres ping
- `POST /v1/session/verify` — read-only session verification

Session **writes** (login/logout/cookie issuance) stay on the monolith. Do not add a second write path.

| Mode | When | Reads |
|------|------|-------|
| Redis-only | `REDIS_URL` set | `{REDIS_PREFIX}:session:{sha256(token)}` — no DB row required |
| Auth-schema | `REDIS_URL` unset | `auth.sessions` ⋈ `auth.users` (ADR 003) |

Default listen: `127.0.0.1:4001` (`PORT` overrides).

```bash
cd auth-service
npm ci
npm run lint
npm run check
npm test
npm run dev
```

## A1 — OpenAPI contract freeze

| Artifact | Purpose |
|----------|---------|
| [`openapi/v1.yaml`](./openapi/v1.yaml) | Current contract |
| [`openapi/v1.baseline.yaml`](./openapi/v1.baseline.yaml) | Frozen baseline for breaking-change gate |
| [`.spectral.yaml`](./.spectral.yaml) | Spectral lint rules |

### Operations (9)

1. `POST /login`
2. `POST /logout`
3. `POST /session/verify`
4. `POST /password-reset/request`
5. `POST /password-reset/confirm`
6. `POST /invites` (create)
7. `GET /invites` (list)
8. `POST /invites/{inviteId}/accept`
9. `POST /invites/{inviteId}/revoke`

### Local checks

```bash
# from repo root
npm run auth:openapi:lint
npm run auth:openapi:diff
bash scripts/ci-auth-no-lap-import.sh
```

### Isolation rules

- Never import `@shared/learn-and-play` or client Learn & Play routes/components.
- Never register Learn & Play HTTP routes inside auth-service.
- After Auth work begins: **zero** Learn & Play file modifications on auth branches.
- Independently releasable; no stacked dependency on LAP PRs.

Contract freeze requires Architecture + Security review before bumping `info.version` past draft.
