# OBS-identity [AUX-TBD]: metric instance identity, shutdown flush, and a crisis alert that could not fire

Jira key: to be assigned. This work came out of the AUX-60 dashboard review, and no existing ticket
covers it. Branch: `fix/otel-instance-identity`. Design: [ADR 012](../adr/012-metric-instance-identity.md).
Query rules: [OBSERVABILITY.md](../OBSERVABILITY.md#instance-identity-and-query-rules).

## Defects (all verified)

| ID | Defect | How it was verified | Fixed here |
|---|---|---|---|
| OD-1 | Every production shutdown started a second OTel SDK; the preloaded one was never flushed | Production build with a local collector: two `[otel] started` lines; 7 requests sent just before SIGTERM never arrived (2 → 2). After the fix: one line, 2 → 9 | Yes |
| OD-2 | No `service.instance.id`: processes overwrite each other's series | otelcol-contrib 0.114.0 + Prometheus 3.15, two processes at 1/s and 5/s: 1.0/s stored for a true 6.0/s, 0 resets. After the fix: 1.0 + 5.0 = 6.0/s | Yes |
| OD-3 | `deployment.environment` was always `production` in builds; `service.version` was `1.0.0`/`unknown` | Production build with `DEPLOYMENT_ENVIRONMENT=staging` after the fix: `auxel_target_info` shows `staging` and the build's commit SHA | Yes |
| OD-4 | 17 alert rules and 29 dashboard queries assumed one series per metric | Parsed every rule and dashboard; 35 promtool cases, 19 of which fail against the old rules | Yes |
| OD-5 | `CrisisEvaluationsSilent` (critical) could never fire: plain `and` against an unlabelled `sum()` | promtool on the repo file: no alert after 7 h of flat evaluations with traffic; 6 cases, both firing cases fail against the old rule | Yes |
| OD-6 | A series created on first use loses its first event (first enrollment error shows 0%, first fallback 0/min) | promtool scenarios | No: AUX-60 (F2) |
| OD-7 | The retention worker's counter is never exported (no SDK under `npx tsx`) | Code (`scripts/retention-purge-worker.ts:66`) | No: MI-6 |

## Not in this PR: proposed tickets, each needing an owner

| ID | Defect (verified in code) | Proposed fix | Owner |
|---|---|---|---|
| MI-1 | `retryFailedCrisisEmails` re-sends without a claim, so two instances send the same crisis email (`server/crisisAlerts.ts:102-130`) | Claim each row atomically before sending | Safety |
| MI-2 | A crisis sweep runs on every production boot, once per instance (`server/index.ts:274-278`) | Guard it with a transaction-scoped advisory lock | Safety + engineering |
| MI-3 | `cleanupExpiredApplyIdempotency` takes and releases a session advisory lock in two pool calls, which can land on different connections, so the cleanup can stop silently even with one instance (`server/storage/db/behavior.ts:494-509`) | `pg_try_advisory_xact_lock` inside one transaction | Engineering |
| MI-4 | SIGTERM exits without draining HTTP requests (`server/index.ts:291-305`) | `httpServer.close()` with a time limit before exiting | Engineering / infrastructure |
| MI-5 | Every instance runs every background timer | An advisory-lock guard per job | Engineering (after D-A) |
| MI-6 | OD-7 | Start the SDK in the worker, or record its result elsewhere | Engineering |

## Decisions for owners (TO CONFIRM)

- **D-A, replica count and rollout model:** architecture / infrastructure. This PR is correct for one
  instance or many.
- **D-C, stable instance-id source in deployed environments:** infrastructure. Until decided: a UUID per
  process start, overridable with `OTEL_SERVICE_INSTANCE_ID`.
- **D-D, whether `reusePort` stays on for Linux:** infrastructure.

## Review units

The commits change one file each. Review them in this order:

| Unit | What to check |
|---|---|
| U0: crisis alert (rule + test) | The new `CrisisEvaluationsSilent` expression; its six cases |
| U1: one SDK (`instrumentation.ts` + test) | Only one SDK can exist; shutdown from either bundled copy stops it |
| U4: alert rules (rules + two-instance tests) | Each rule against the before/after table in the plan; thresholds stay global except the per-instance health alerts |
| U2: resource identity (`instrumentation.ts` + tests) | Instance id, environment and version, with their fallbacks |
| U5: dashboards (one commit each) | Counters summed, shared gauges `max`, per-process panels by instance |
| U6: docs | Query rules, `.env.example`, ADR 012, this record |

`deploy/observability/prometheus.yml` is unchanged. The repro showed Prometheus already keeps the instance
as `exported_instance`.
