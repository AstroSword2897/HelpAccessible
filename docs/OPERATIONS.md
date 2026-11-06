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
- Child-profile **ownership checks** on data routes — see `assertOwnsChild` in `server/security/authMiddleware.ts` and `assertChildAccess` in `server/security/childAccess.ts`.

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

### Migrations, shutdown and storage on a deploy

- **Migrations run as a release job (B3).** The app image still holds only `dist/`, `node_modules` and `package.json`; migrations ship in a separate image from the same commit (`docker build --target migrate`), which runs `scripts/release-migrate.sh` before the new app version starts (Compose: the `migrate` service; `app` waits for it to complete successfully). The job applies pending migrations through `scripts/migrate.sh` (lock, ledger, checksum refusal), fails if anything is still pending, and prints `{"event_type":"migrations_release",...}`. It **refuses (exit 3)** a database with tables but no ledger, which would otherwise have every migration replayed onto live data: baseline it once with `scripts/migrate.sh --baseline-through <last applied>`. It also refuses an empty database, where a first deploy is bootstrapped by hand (`npm run db:push`, then `npm run db:migrate`). See [../migrations/README.md](../migrations/README.md) and [backlog/B3-migrations-release-job.md](backlog/B3-migrations-release-job.md).
- **Postgres TLS (B4):** production connects only with `sslmode=verify-full` to a DNS host name: no IP address (the driver does not verify IPs), no `require`/`verify-ca`, no repeated `sslmode`/`host`. Every other route that carries data or a credential needs TLS too: `rediss://`, `https://` for services, the bucket, telemetry and Mailgun, and `smtps://` or required STARTTLS. Service secrets must differ. Same-machine exceptions only, by `DATABASE_TLS_POLICY` / `TRANSPORT_TLS_POLICY`: `local-proxy` (a sidecar or proxy, allowed when deployed) or `allow-plaintext` (local runs and drills, refused when `AUXEL_ENV` or `DEPLOYMENT_ENVIRONMENT` names a deployment). Deployments set `AUXEL_ENV=production` (or `DEPLOYMENT_ENVIRONMENT`). Full contract: `docs/backlog/B4-db-tls-policy.md`; driver proof: `bash scripts/drill-db-tls.sh`.
- **Stopping:** the app drains in-flight requests for up to `SHUTDOWN_DRAIN_TIMEOUT_MS` (default 10 s) after SIGTERM, then closes its relay, telemetry and pool. Give the container a stop grace period longer than that; Docker's default is 10 s.
- **Readiness:** the Caddy edge probes `GET /ready` every 10 s. Once shutdown starts it answers 503 and the server **keeps serving** for `SHUTDOWN_NOT_READY_DELAY_MS` (default 11 s, bounded 0–60 s; `server/gracefulShutdown.ts`) so the edge can notice, then stops accepting and drains. The container stop grace period must cover that delay plus `SHUTDOWN_DRAIN_TIMEOUT_MS`.
- **Object storage:** production refuses to start without `OBJECT_STORE_BUCKET`. Bucket privacy and server-side encryption are set on the bucket; the app requests neither.
- **Release features:** check the build against the approved values with `npm run release:manifest -- --expect release/v1.0.features.json`.
- **Deletion across stores (S3-4):** Redis event-stream retention runs on a schedule (`server/events/streamRetention.ts`); voice-service embedding deletions are retried until confirmed (`sweepPendingVoiceDeletions`, `server/accountDeletion/pendingVoiceDeletions.ts`); deleted accounts are recorded as tombstones (migration `078_account_deletions`) and re-applied after a backup restore (`server/accountDeletion/restoreReapply.ts`, `deploy/runbooks/account-deletion-restore.md`). Still open: logs and traces are outside deletion, and `mlplatform` rows are not deletable (master audit PRV-03/PRV-04).

For **beta testing** logistics, see **[BETA_TESTING.md](./BETA_TESTING.md)**.
