# On-call runbook

## Escalation

1. **P0 — Crisis / safety** — [`instructional-safety-critical-halt.md`](instructional-safety-critical-halt.md); crisis delivery path in [`server/crisisAlerts.ts`](../server/crisisAlerts.ts). **Never** suppress `child_safety_signal`.
2. **P1 — Behavior pipeline** — [`behavior-pipeline-alerts.md`](behavior-pipeline-alerts.md)
3. **P1 — TTS / voice** — [`tts-failure-alerts.md`](tts-failure-alerts.md)

## Paging verification (staging)

1. Deploy [`deploy/observability/alertmanager.prod.yml`](../deploy/observability/alertmanager.prod.yml) with PagerDuty + Slack secrets.
2. Run `npx tsx test/synthetics/runner/emitFailProbe.ts`
3. Confirm PagerDuty incident + `#ops` Slack message within 2 minutes.

## Crisis delivery failure

| Symptom | Check |
|---------|--------|
| Email not received | `crisis_alert_deliveries` status; Mailgun logs |
| Retries exhausted | `failed_permanent` after 4 attempts |
| Therapist missing | `therapist_child_links` active for child |

## Halt flags

- `INSTRUCTIONAL_SAFETY_CRITICAL_HALT=on` — blocks instructional auto-apply only
- `INSTRUCTIONAL_PILOT_HALT=on` — see [`instructional-pilot-halt.md`](instructional-pilot-halt.md)
