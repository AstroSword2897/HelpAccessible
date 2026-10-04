# Runbook: child-mode incident response

Child mode locks a caregiver's tablet session to one child. While it is on, the server refuses every API route that is not on `CHILD_MODE_ALLOWED_ROUTES` (`server/security/childModeGate.ts`) with `403 CHILD_MODE_LOCKED`. Caregiver-write handlers also refuse child mode themselves through `assertNotChildMode`, as a second layer.

**Talk is never part of an incident fix.** Talk/AAC routes stay reachable in child mode. Never block them to stop an alert.

## Signals

| Signal | Where |
|---|---|
| Counter `child_mode.blocked_requests_total` (labels `source`: `gate` or `handler`; `method`) | `server/observability/metrics.ts`. In Prometheus it is `auxel_child_mode_blocked_requests_total` (or `..._total_total`, depending on the collector's translator) |
| Alert `ChildModeBlockedSpike` | `deploy/observability/prometheus-rules.yml`: more than 0.2/s for 10m |
| Request logs | `403` responses with body code `CHILD_MODE_LOCKED`, with method and path |

## What the alert usually means

1. **A client bug** loops a caregiver request (for example a polling hook for a caregiver page left mounted on the tablet). You'll see one method and path repeating, all with `source=gate`.
2. **Someone probing from a tablet:** many different caregiver paths from one session.
3. **An allowlist regression:** any `source=handler` count means a request **got past the gate** and was stopped only by the handler's own check. **Treat this as a security incident**, even at a low rate.

## Triage

1. Split the rate by label: `sum by (source, method) (rate({__name__=~"auxel_child_mode_blocked_requests_total(_total)?"}[10m]))`.
2. **If `source=handler` is above 0:**
   - Diff `CHILD_MODE_ALLOWED_ROUTES` against the last release, and find the caregiver route that was added. Revert that change, or redeploy the previous release.
   - Do not "fix" it by loosening the handler.
   - Tell the Security/Privacy owner, and record the incident in the PR that reverts it.
3. **If it is `source=gate` only:** find the repeating path in the request logs.
   - **Caregiver page left mounted on the tablet:** fix the client. Since 1a, `ProtectedRoute` fails closed, so this should be rare.
   - **The route should be child-reachable:** that is a product change. It needs Security review, a row in `docs/PRIVACY_IMPACT_AU-PLAY-02.md`, and an allowlist entry with a comment. Never add it to the allowlist as an incident fix.
4. If one session is probing, the caregiver can end child mode with their PIN. Nothing child-facing has to change.

## Rollback levers

- Revert the release that changed the allowlist or a handler. The gate fails closed, so reverting is safe.
- Feature flags don't apply: the gate is not flag-controlled, on purpose.

## Related

- Slice 1a: PR #161, `server/routes/caregiverSettings.childMode.test.ts` (a table-driven test asserting every caregiver route returns 403 in child mode).
- `docs/runbooks/on-call.md` for paging.
