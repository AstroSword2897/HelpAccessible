# Operations: host security, pen tests, and safety (AUX-4, AUX-5, AUX-6)

## AUX-5 — Antivirus & endpoint protection

The AuXel **web app does not install antivirus**. Protection belongs to:

- **Developer machines:** OS vendor updates, reputable AV if required by policy.
- **Production hosts:** Cloud provider hardening, minimal attack surface, SSH key auth only.

## AUX-4 — “Data breaches and hacking” experiments

**Do not** use production user data for adversarial experiments.

- Use **staging** environments with synthetic accounts.
- Engage **external penetration tests** or bug bounty programs for production.
- Follow **[SECURITY.md](./SECURITY.md)** and rate-limit behavior before publishing.

## AUX-6 — Safety procedures (operational)

Recommended org-level practices (outside the repo):

- Incident response playbook (who to notify, how to rotate `DATABASE_URL` and session secrets).
- Backup strategy for Postgres (Neon/Supabase automated backups).
- Access control: who can deploy and who can read production logs.

## Application-level safety (implemented)

- Rate limits on `/api` and stricter limits on auth routes — see `server/security/rateLimit.ts`.
- Session tokens stored hashed; password reset invalidates sessions.
- Child-profile **ownership checks** on data routes — see `assertOwnsChild` in `server/routes.ts`.

---

## Docker app image

Production-style Node image lives at the repo root [`Dockerfile`](../Dockerfile). Compose service `app` is behind profile `app` so default sidecar `docker compose up` is unchanged.

```bash
# Build
AUXEL_BUILD_SHA=$(git rev-parse HEAD) docker compose --profile app build app

# Run (needs `.env` with DATABASE_URL + PUBLIC_APP_URL=https://…)
docker compose --profile app up -d app

curl -sS http://127.0.0.1:3000/health   # {"status":"ok"} — liveness, no checks
# GET /ready is the dependency probe. `npm run verify:routes` asserts both stay JSON (not SPA HTML).
```

Do not bake secrets into the image; pass them via Compose/`env_file`. See [REDIS.md](./REDIS.md) for Redis and [.env.example](../.env.example).

For **beta testing** logistics, see **[BETA_TESTING.md](./BETA_TESTING.md)**.
