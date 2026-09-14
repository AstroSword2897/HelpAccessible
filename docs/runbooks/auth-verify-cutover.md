# Auth verify cutover runbook (P5a / S2)

**Flags (default OFF):** `AUTH_VERIFY_VIA_SERVICE`, `AUTH_SERVICE_URL`

**Rollback:** set `AUTH_VERIFY_VIA_SERVICE=0` (or unset). Monolith local session verify remains available.

## Metrics (operator)

- Session verify success rate
- Fail-closed error rate (auth-service unreachable → deny)
- p99 verify latency

## Fail-closed

[`server/authVerifyPolicy.ts`](../../server/authVerifyPolicy.ts) must fail closed when verify-via-service is ON and the sidecar is unreachable. Do not log session tokens.

## Pre-prod checklist

- [ ] `AUTH_SERVICE_URL` is HTTPS in production
- [ ] No secrets in git
- [ ] Cookie / session verify path documented
- [ ] CI: `authVerifyPolicy` + session-verify tests green
- [ ] Staging smoke: n≥10 requests, success ≥99% **or** record blocked access below

## Staging smoke procedure

```bash
# Operator only — do not fabricate results
# 1. Deploy auth-service + set AUTH_VERIFY_VIA_SERVICE=1 on staging
# 2. Hit authenticated endpoints n>=10
# 3. Record success rate and timestamps in docs/TICKET_REALITY.md
```

If staging credentials are unavailable:

```text
staging_access=blocked
owner=platform-ops
next_action=provision staging AUTH_SERVICE_URL + flag enablement window
last_checked=<ISO8601>
```

## Explicit non-claims

This runbook does **not** prove staging smoke success, production rollout, or OpenAPI promotion past `*-draft`.
