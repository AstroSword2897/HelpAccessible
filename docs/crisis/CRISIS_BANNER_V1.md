# Crisis banner and alerts in V1 (plan 2.5; A-1, A-14; v1_intel §3)

The crisis banner and the crisis engine are both in V1. This document is the behaviour they must have. Code that
disagrees with it is a defect.

## What AuXel says it is, and is not
- Every crisis alert, in the app and by email, carries this line: "AuXel is not an emergency service. If anyone is
  in danger, call 911 or your local emergency number." (`CRISIS_EMERGENCY_LINE`, `shared/behavior/crisisCopy.ts`).
- AuXel never claims to predict, detect or monitor a crisis. It reports what a person pressed, and patterns in what
  caregivers logged. Copy says what happened, in plain words. It never shows internal ids (pattern, intervention,
  board) and never blames ("neglect").

## What raises an alert

| Trigger | Raised by | Severity | Suppressed after resolve? |
|---|---|---|---|
| `child_safety_signal` | The child presses a registered safety tile on Talk (`POST /api/crisis/child-signal`) | critical | **Never** |
| `caregiver_sos` | The caregiver presses SOS (`POST /api/crisis/sos`) | urgent, or critical when an action-level pattern is active | **Never** |
| `pattern_threshold` | The crisis engine: the same action-level pattern in the last two analysis windows | warning, urgent or critical by count | 72 h |
| `recommendation_neglect` | The crisis engine: a suggested step not marked done for ≥ 5 days | by days | 48 h |

- **A person asking for help is never suppressed** (`server/crisisHumanSignal.ts`). Suppression exists only to
  stop the engine re-raising the same pattern from the same data.
- **A repeat press.** While the earlier alert of that kind is unacknowledged and less than 10 minutes old, a new
  press joins it (no second email burst). The child sees "A grown-up already knows. Help is on the way." In every
  other case (the earlier alert is acknowledged, escalated, or older), the earlier alert is closed with the note
  "Closed by AuXel: a new request for help replaced this alert." and a new alert goes out.
- A synthetic-monitoring household (plan 1.3c) raises alerts like any other, and they show in app. No email is
  sent, and no reminder (`crisis_delivery_suppressed_synthetic` in the log). This lets the SOS journey run against
  staging without notifying anyone.

## Who is told, and how
- **Recipients:** the child's caregiver and every linked therapist.
- **In app:** the banner on the caregiver dashboard. It is marked seen when the recipient views it.
- **Email:** when the recipient has an email address and email is configured.
  - Up to 4 attempts, with backoff 0, 1, 5 and 30 minutes (`EMAIL_RETRY_*`, `server/crisisAlerts.ts`).
  - After the 4th failure the delivery is `failed_permanent`, and the banner says "Email: could not be sent. Check
    the email address in settings" (never "will retry").
- **Reminder:** an alert still unacknowledged after 15 minutes (critical) or 60 minutes (urgent) gets exactly one
  reminder email to every recipient, subject "Reminder: …". It is claimed atomically, so it is sent once even with
  several server instances. Warning-level alerts get no reminder; they stay on the banner.
- A delivery job failure is logged (`crisis_job_failed`, `crisis_delivery_record_failed`), never swallowed. A
  failure inside delivery never stops the server or Talk.

## States

```
raised (open) ──acknowledge──▶ acknowledged ──escalate──▶ escalated
     │                               │                         │
     └──────────── resolve ──────────┴────────── resolve ──────┴──▶ resolved
open, unacknowledged 15/60 min ──▶ one reminder email (state unchanged)
any open alert + a new press of the same kind (not a recent unacknowledged one) ──▶ resolved (superseded) + new alert
```

| State | Caregiver sees | Caregiver can |
|---|---|---|
| open | The full banner: title, plain description, delivery line, emergency line | Acknowledge, Mark resolved, Get help |
| acknowledged | The compact banner: title, delivery line, emergency line | Mark resolved, Get help (records who they are contacting) |
| escalated | The compact banner, plus "Escalated — handoff recorded." | Mark resolved |
| resolved | Nothing on the banner (the event stays in history) | — |

- Only the child's caregiver can acknowledge, escalate or resolve (403 otherwise).
- A linked therapist receives the alert and can view it and mark it seen, but cannot change it. Their
  acknowledgement would quieten the caregiver's banner, and their resolve would close it, before the caregiver had
  seen it. (Decision F-2, AUTHZ-1; confirmed by the owner 2026-10-17: the caregiver closes the alert, not the
  therapist.)
- An acknowledge note is kept on the event (`triggerPayload.acknowledgeNote`).
- Delivery is by email and in app only. There is no SMS, push, PagerDuty or emergency-services integration in V1.

## Proof
- `server/crisisRoutes.test.ts`:
  - SOS and safety tile fire despite a suppression rule;
  - an escalated SOS is superseded and a new one goes out;
  - resolving an SOS creates no suppression;
  - resolving an engine alert does.
- `shared/behavior/crisisCopy.test.ts`: no ids, and no "neglect", in caregiver copy.
- The reminder's at-most-once claim was probed on MemoryStorage and on Postgres (local, 2026-10-17).
- Still to come: `crisis_sos.yaml` on staging (plan 1.3), with synthetic delivery suppressed (1.3c).
