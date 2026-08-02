# Redis hosting for AuXel

AuXel uses Redis (when `REDIS_URL` is set) for:

- Runtime cookie sessions (multi-instance-safe)
- Optional behavior pipeline cache
- Transactional **outbox relay** → **Redis Streams** domain event bus (`{REDIS_PREFIX}:events`, default `auxel:events`)
- **Global rate limits** (`auth` / `api` IP windows and password-reset OTP send caps) via `{REDIS_PREFIX}:rl:*` keys

Redis is **optional** for core APIs: without `REDIS_URL`, sessions stay in Postgres, the outbox relay no-ops, and rate limits use an **in-process** fixed window (not shared across replicas). If Redis errors while configured, rate limiting **falls back to in-process** so the API stays available. See [EVENTS.md](./EVENTS.md) and [ARCHITECTURE.md](../ARCHITECTURE.md) (graceful degradation).

**Do not self-host Redis on a random VPS for production** unless you specifically want to own backups, security patches, monitoring, and uptime.

---

## Stage guide

### Right now (development) — host Redis on your machine via Docker

```
Your computer
 ├── AuXel backend (`npm run dev`)
 ├── PostgreSQL
 └── Redis container (Docker)
```

**Cost:** $0

```bash
# From repo root — starts Redis on localhost:6379
docker compose up -d redis

# .env
REDIS_URL=redis://localhost:6379
REDIS_PREFIX=auxel
```

Then restart the Node app. Startup diagnostics should show `Redis / event bus: on`.

Useful checks:

```bash
docker compose ps
docker exec -it auxel-redis redis-cli ping   # PONG
redis-cli -u redis://localhost:6379 ping     # if redis-cli installed on host
```

Stop / remove:

```bash
docker compose stop redis
docker compose down            # stop + remove container (data volume kept if named)
```

Prefer **Docker Redis** for local parity with “containerized companion services.” A Homebrew `redis` install also works on port 6379, but Docker is the documented default for this stage.

Observability stack + HTTPS edge (optional): `docker compose up -d` (or selective services) — see [OBSERVABILITY.md](./OBSERVABILITY.md).

---

### When you deploy publicly (first users / beta) — managed Redis

Host Redis **separately** with a managed provider.

**Best low-cost choice:** [Upstash Redis](https://upstash.com/)

Why:

- Free / cheap tier
- No server management
- Scales automatically
- Works well with web apps (TLS URL)

```
AuXel API Server
       |
       v
Upstash Redis
```

Set production env (example shape — use the URL Upstash gives you):

```bash
REDIS_URL=rediss://default:PASSWORD@REGION.upstash.io:6379
REDIS_PREFIX=auxel
```

Use `rediss://` (TLS) when the provider requires it.

---

### Later when AuXel grows — same cloud as the API

Move Redis into the same cloud ecosystem as the backend.

Example:

```
AWS
 ├── API servers
 ├── ElastiCache Redis
 ├── Database
 └── Storage
```

Equivalents on other clouds (ElastiCache-class managed Redis) are fine; keep Redis private to the VPC and never expose it to the public internet.

---

## Summary

| Stage | Where Redis lives | Notes |
|-------|-------------------|--------|
| **Today (dev)** | Docker on your machine | `$0`; `docker compose up -d redis` |
| **Beta (first users)** | Upstash (or similar managed) | Free/cheap; no ops burden |
| **Scale** | AWS ElastiCache (or cloud equivalent) | Same VPC as API + DB |

---

## Related

- Domain events / outbox / Streams: [EVENTS.md](./EVENTS.md)
- Env vars: [README.md](../README.md) (`REDIS_URL`, `REDIS_PREFIX`)
- Compose service: [`docker-compose.yml`](../docker-compose.yml) (`redis`)
