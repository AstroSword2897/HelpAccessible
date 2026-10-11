# MI-4: SIGTERM drains in-flight requests before the process exits

_Tier A (record integrity: a write cut off mid-request during every deploy or restart). Branch
`fix/mi-4-sigterm-drain` from `origin/main` @ `a6e4ce5`. Plan: ACTIVE PLAN, Step 3 ("MI-4: SIGTERM
drain"); listed in `docs/backlog/OBS-identity.md`._

## 1. Problem (code reading, 2026-10-10; red test in §5)

`server/index.ts` handles SIGTERM and SIGINT like this: stop the outbox relay, flush OpenTelemetry,
then `process.exit(0)`. It never:
- stops accepting new connections;
- waits for requests already in progress, so a tablet's session-log, tablet-event or ABC write that
  is mid-request gets its connection dropped, and the outcome on the client is unknown;
- tells the load balancer it's going away: `/ready` keeps answering 200 until the process dies;
- closes the Postgres pool.

That happens on every deploy, restart or scale-down.

## 2. Intended behaviour

On SIGTERM or SIGINT, once:
1. **Draining:** `/ready` answers 503 `{ status: "draining" }` from now on, so the load balancer
   stops routing here. `/health` (liveness) is unchanged.
2. **Stop accepting:** `httpServer.close()`, and idle keep-alive sockets are closed.
3. **Wait** for in-flight requests to finish, up to `SHUTDOWN_DRAIN_TIMEOUT_MS` (default 10 000 ms,
   bounded 0–60 000). After that, any connection still open is destroyed, and the count is logged.
4. **Stop background work**, in order, each step guarded so one failure doesn't skip the rest: the
   outbox relay, OpenTelemetry, then the Postgres pool.
5. Exit 0. A second signal while draining doesn't start a second shutdown.

**Unchanged:** the startup path, `/health`, readiness checks when not draining, and the relay and
OTel shutdown calls themselves.

## 3. Governance

- Record integrity: an accepted request runs to completion, or never starts.
- Deploy: the platform's stop grace period must be at least the drain timeout plus a little.
  Documented here; there's no platform config in the repo to change.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `server/gracefulShutdown.ts` (new) | `createGracefulShutdown({ server, drainTimeoutMs, steps, log })`: the ordered drain, idempotent |
| `server/readiness.ts` | `markDraining()`; readiness is `draining` (503) once marked |
| `server/index.ts` | Wires SIGTERM/SIGINT to the shutdown, with the relay, OTel and pool steps |

## 5. Tests (red first)

`server/gracefulShutdown.test.ts`, with a real HTTP server on an ephemeral port:
- a slow request in progress when shutdown starts still completes with 200;
- a new connection after shutdown starts is refused;
- the steps run after the drain, in order, and one throwing doesn't stop the next;
- a request that never ends is cut off at the drain timeout, so shutdown still finishes;
- calling shutdown twice runs it once.

`server/readiness.test.ts`: after `markDraining()`, readiness is 503 `draining`, whatever the
dependency checks say.

## 6. Evidence

_Filled in after implementation._
