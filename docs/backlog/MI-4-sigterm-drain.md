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

## 6. Evidence (2026-10-10)

**Status:** Confirmed defect, fixed.

**Red before the fix:** `readiness.test.ts` "draining" failed (`markDraining is not a function`);
`gracefulShutdown.test.ts` couldn't import the module.

**Green after (10/10 in the two files):**
- a request 300 ms into its work when shutdown starts still returns 200;
- a connection opened after shutdown starts is refused;
- the steps run only after that request has finished, in order (relay, OpenTelemetry, pool);
- a request that never ends is cut off at the drain timeout, so shutdown still finishes;
- one failing step doesn't stop the next;
- two signals run the shutdown once;
- readiness answers `draining` once shutdown starts, whatever the dependency checks say.

**By hand, against the real server** (`tsx server/index.ts`, port 3111, no database):
`/ready` was 200, then SIGTERM; the log shows "shutdown: in-flight requests drained", the process
exited 0, and nothing was left listening.

**Mutation checks** (isolated worktree, clean tree before and after at `a5194ed`; restored with
`git checkout --`). All 5 killed:

| # | Mutation | Killed by |
|---|---|---|
| G1 | Doesn't wait for the drain | 2 tests |
| G2 | No forced close at the timeout | timeout test |
| G3 | A failing step skips the rest | step test |
| G4 | Not idempotent | signal test |
| G5 | Readiness ignores draining | readiness test |

**Runs:**
- `tsc`: clean; `ci-eslint-new`: no new errors. (`server/index.ts` already had 1 error and 2
  warnings on `main`, none on lines changed here.)
- Local CI mirror (`ci.yml`): 23/23 at `a5194ed` (4532 unit tests with Postgres).
- Extra jobs: 10/10, with Semgrep 0 findings.

**Deploy note:** set the platform's stop grace period to at least `SHUTDOWN_DRAIN_TIMEOUT_MS`
(default 10 s) plus a few seconds, and point the load balancer's health check at `/ready`. There is
no platform config in this repository to change.

**Not covered:** an in-flight request that hits the drain timeout is cut off (by design); clients
retry. Multi-instance coordination (MI-1, MI-2, MI-5, MI-6) is deferred.

## 7. Review round 2 (2026-10-14): give the load balancer time, and survive a second signal

_Found in review of the pushed PR; both confirmed in `server/index.ts` and `gracefulShutdown.ts`._

**Problem.**
- `markDraining()` and `server.close()` ran in the same moment. The edge probes `/ready` every
  10 s (`deploy/caddy/Caddyfile`, `health_interval 10s`), so for up to 10 s after the signal it
  still routes new connections here, and they were refused. §2 step 1's promise ("traffic moves
  away") was not kept.
- The handlers used `process.once`. After the first signal there was no listener, so a second
  SIGTERM or Ctrl-C hit Node's default action and ended the process in the middle of the drain,
  skipping the relay, OpenTelemetry and pool steps. §2 step 5 says a second signal doesn't start a
  second shutdown.

**Intended behaviour.**
1. On the first signal: stop the recurring jobs, mark not ready (`/ready` answers 503), and **keep
   serving** for `SHUTDOWN_NOT_READY_DELAY_MS` (default 11 000 ms, bounded 0–60 000: one probe
   interval plus margin). Only then stop accepting and drain (§2 steps 2–4). A delay of 0 is the
   old behaviour.
2. Later signals while shutting down are ignored (logged), not fatal. The handlers stay installed;
   shutdown still ends by itself, bounded by the delay plus `SHUTDOWN_DRAIN_TIMEOUT_MS`.
3. The platform's stop grace period must cover delay + drain + the steps: `docker-compose.yml`
   gives the app 45 s (11 + 10 + steps, with margin); Docker's default is 10 s, which would kill
   the process during the delay.

**Tests (red first):** during the delay a new connection is still accepted and not-ready is
already reported; after it, connections are refused; a delay of 0 changes nothing; the environment
value is bounded; a second signal neither starts another shutdown nor removes the handler.

**Evidence (2026-10-14).**
- *Red before:* the grace-delay test (a request during the delay was refused) and the signal tests
  (no installer; the second signal was fatal) failed; the environment-value cases had nothing to
  call.
- *Green after:* 15/15 in `gracefulShutdown.test.ts`; typecheck clean. The compose file parses and
  gives the app `stop_grace_period: 45s` (`docker compose config` could not run here: it needs an
  unrelated Grafana secret, and Docker is not responding).
- *Mutations* (clean tree, restored with `git checkout --`). All 6 killed: no delay; never
  reporting not ready; reporting not ready only after the delay; a second signal starting again;
  the handler removed after the first signal; the delay left unbounded.
- *Not covered:* a real rolling deploy behind Caddy. The 11 s default assumes the edge's 10 s probe
  interval (`deploy/caddy/Caddyfile`); a different edge needs a different value.
