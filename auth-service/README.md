# Auth Service (extraction)

**Branch base:** always from `main` — never from Learn & Play feature branches.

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
