# 3.4–3.8 Provider-independent operations

V1 plan Part 3 ("start now, with no provider needed"). Tier B. Built in the V1 batch (2026-10-20).

## Intended behaviour
| Item | Must | Must not |
|---|---|---|
| 3.4 Runbooks | `deploy/runbooks/rollback.md` lists every forward-only migration and what to do instead of undoing it; `deploy/runbooks/restore-drill.md` is a timed, recorded drill that includes `account-deletions-reapply` | Tell anyone to run `_down` files in production |
| 3.5 Dashboards | Four dashboards (release control, Talk reliability, data integrity, security and infrastructure); every panel shows "No data" when its series is missing | Turn a missing series into 0 (`or vector(0)`) |
| 3.6 Alerts | Every alert has `for:`, a severity and a `runbook_url` to a section of `deploy/runbooks/alerts.md`; new alerts on quarantine use, unkeyed hashes, outbox age, deletion age, absent Talk series and Talk server failures, each with a firing and a quiet test | Delay a safety page: the six alerts that fire on one occurrence get an explicit `for: 0m` |
| 3.7 Collector | Drops forbidden label keys (from the metric registry) from every metric before export | Touch spans (they may carry the HMAC-hashed child id by policy) or drop auto-instrumentation labels such as `http.route`, `db.operation.name`, `error.type` |
| 3.8 Egress | `scripts/egress-check.ts` fails on any destination observed in client spans that the environment did not configure, and on denied hosts (OpenAI: A-8/VERIFY-4; source sites: A-11) | Read "nothing observed" as a pass (exit 2) |

## Governance and decisions
- Thresholds marked **proposed** in the rules and runbook (Talk failures 5%, outbox age 10 min / 1 h, deletion pending 1 day / 7 days, restore targets) wait for the owner's confirmation. **TO CONFIRM: owner.**
- Owner roles in the runbook and registry are roles, not people (6.5 maps them).
- `runbook_url` points at `main` on GitHub. If the repository moves, `scripts/check-alert-rules.test.ts` holds the base URL.
- Existing dashboards that use `or vector(0)` were not changed (out of scope); the rule applies to the V1 dashboards.

## Responsibilities
| File | Owns |
|---|---|
| `deploy/observability/prometheus-rules.yml` | Alert expressions, `for:`, severity, `runbook_url` |
| `deploy/observability/tests/v1-ops-rules.test.yml` | Firing and quiet cases for the new alerts (promtool) |
| `deploy/observability/tests/*.test.yml` | Existing cases, now expecting `runbook_url` |
| `deploy/runbooks/alerts.md` | One section per alert |
| `scripts/check-alert-rules.test.ts` | `for:`, severity, URL form, and that the section exists |
| `deploy/observability/grafana/.../auxel-{release-control,talk-reliability,data-integrity,security-infra}.json` | V1 dashboards |
| `deploy/observability/tests/v1-dashboards.test.ts` | "No data", no `vector(0)` on V1 dashboards |
| `scripts/ci-dashboard-queries.mjs` | Now finds every instrument source file (it missed the OBS-1 and S3-4 metric modules) |
| `deploy/observability/otel-collector.yaml` | `attributes/drop-forbidden-labels` on the metrics pipeline |
| `deploy/observability/tests/collector-scrub.test.ts` | Config mirrors the registry; the real collector removes the keys |
| `scripts/ci-install-otelcol.sh` | Pinned-checksum collector install for CI |
| `scripts/egress-check.ts`, `deploy/egress-allowlist.json` | Egress comparison and the expected/denied destinations |
| `.github/workflows/observability-rules.yml` | Runs all of the above; `collector` job requires the binary |

## Evidence (local, L1; this machine has no staging)
- `promtool test rules deploy/observability/tests/*.test.yml` (promtool 3.15.0): 7 files SUCCESS. Mutations: dropping
  the first-appearance clause of `QuarantineProhibitedUse`, or the traffic guard of `TalkMetricsAbsent`, each fail a case.
- `scripts/check-alert-rules.test.ts`: 54 pass (52 alerts). Renaming one runbook section fails it.
- `ci-dashboard-queries.mjs`: 124 queries across 13 dashboards OK; its self-test OK.
- `collector-scrub.test.ts` with otelcol-contrib 0.114.0: forbidden keys removed, allowed keys kept. Removing the
  camelCase rule fails both the config and the runtime test.
- `egress-check.test.ts`: 8 pass.

## Not verified
- The egress check has not run against a real Tempo (no staging): the answer format is from Tempo's search API
  documentation. **VERIFICATION NOT RUN** against staging (plan 3.9).
- The restore drill has not been run against a provider backup; its record table is empty.
- Alert routing (Alertmanager receivers, who is paged) is unchanged and depends on 6.5.
