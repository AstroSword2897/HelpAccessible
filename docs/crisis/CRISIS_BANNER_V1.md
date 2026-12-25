# Crisis banner and alerts in V1 (plan 2.5; A-1, A-14; v1_intel §3)

The crisis banner and the crisis engine are both in V1. This is how they must behave. Code that disagrees with this
document is a defect.

## What AuXel says it is, and is not
- Every crisis alert, in the app and by email, carries this line: "AuXel is not an emergency or monitoring service."
  (`CRISIS_EMERGENCY_LINE`, `shared/behavior/crisisCopy.ts`).
- **The app never says "call 911" (owner decision, 2026-10-27).** The earlier line added "If anyone is in danger,
  call 911 or your local emergency number." to every alert, including "A pattern worth a look". That turned a
  look-back at logged moments into an emergency instruction. Any emergency-number wording needs a new owner decision.
  It would have to be shown only where a person raised the alert, and it would need a regional number.
- **A pattern alert says which pattern.** It names each pattern in plain words, for example "after a hard moment,
  your child takes a while to start communicating on the tablet again". It never shows the internal pattern id or the
  engine's clinical label ("antecedent → behavior correlation"). The plain names live in `PATTERN_PLAIN_NAMES`
  (`shared/behavior/patternTaxonomy.ts`), and suggestion cards and the ABC Log use the same names. There is one per
  pattern id, so a new pattern can't ship without one.
- AuXel never claims to predict, detect or monitor a crisis. It reports what a person pressed, and patterns in what
  caregivers logged. Copy says what happened, in plain words. It never shows internal ids (pattern, intervention,
  board) and never blames ("neglect").

## What raises an alert

| Trigger | Raised by | Severity | Suppressed after resolve? |
|---|---|---|---|
| `child_safety_signal` | The child presses a registered safety tile on Talk (`POST /api/crisis/child-signal`) | critical | **Never** |
| `caregiver_sos` | No longer raised: SOS was removed completely on 2026-12-24 (V1-13), button and route. The type stays so alerts raised before then still display | urgent, or critical when an action-level pattern is active | **Never** |
| `pattern_threshold` | The crisis engine: the same action-level pattern in the last two analysis windows | warning, urgent or critical by count | 72 h |
| `recommendation_neglect` | The crisis engine: a suggested step not marked done for ≥ 5 days | by days | 48 h |

- **What the child is told (owner decision 2026-12-01, P0-4).** Only what the system knows: the message was
  recorded and delivery was attempted. Never that a grown-up has been notified, already knows, or that help is on
  the way: delivery can fail, and a sent notification is not a read one.

  | Moment | Title | Message |
  |---|---|---|
  | The server stored the alert | Message sent | Your message was recorded for your grown-up. |
  | A repeat press joins an open alert, or a press within 5 s of a confirmed send | Message sent | Your message is already recorded for your grown-up. |
  | A send is still in flight | Still sending | Your message is still being sent. |
  | The send failed | Could not send message | Please try again. |

  The failure message is always "Please try again." A technical reason ("Failed to fetch", "Child not found") goes to
  the tablet's error handler (logged in development) and is never shown to the child. The copy lives once, in `shared/crisis/childCrisisCopy.ts`.
  The tablet and the server's SOS and child-signal routes both use it, so the child never sees two wordings for the
  same state.

  `scripts/ci-banned-copy.mjs` fails on any of these anywhere in product copy, matched across any whitespace,
  including line breaks:
  - "help is on the way", "help is on its way", "help is coming";
  - "has been notified", "have been notified", "was notified", "were notified", "was just notified";
  - "has been alerted", "was alerted";
  - "already knows".
- **A person asking for help is never suppressed** (`server/crisisHumanSignal.ts`). Suppression exists only to
  stop the engine re-raising the same pattern from the same data.
- **A repeat press.** While the earlier alert of that kind is unacknowledged and less than 10 minutes old, a new
  press joins it (no second email burst). The child sees "Your message is already recorded for your grown-up." In every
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
  - **An email that was never queued is "not sent", never "sending" (2026-10-27).** A recipient can have an address
    but no email delivery row, as in a synthetic household. The delivery summary is then `not_sent`, and the banner
    says "Email: not sent". Before this it said "Email: sending…" for good, a status for a message that would never
    go out.
- **Reminder:** an alert still unacknowledged after 15 minutes (critical) or 60 minutes (urgent) gets exactly one
  reminder email to every recipient, subject "Reminder: …". It is claimed atomically, so it is sent once even with
  several server instances. Warning-level alerts get no reminder; they stay on the banner.
- A delivery job failure is logged (`crisis_job_failed`, `crisis_delivery_record_failed`), never swallowed. A
  failure inside delivery never stops the server or Talk.

## States

```
raised (open) ──acknowledge──▶ acknowledged ──escalate──▶ escalated
     │ └─────────────── escalate ("Get help"; also records the acknowledgement) ──────▶ escalated
     │                               │                         │
     └──────────── resolve ──────────┴────────── resolve ──────┴──▶ resolved
open, unacknowledged 15/60 min ──▶ one reminder email (state unchanged)
any open alert + a new press of the same kind (not a recent unacknowledged one) ──▶ resolved (superseded) + new alert
```

| State | Caregiver sees | Caregiver can |
|---|---|---|
| open | The full banner: title, plain description, delivery line, "not an emergency or monitoring service" line | Acknowledge, Mark resolved, Get help |
| acknowledged | The compact banner: title, delivery line, "not an emergency or monitoring service" line | Mark resolved, Get help (records who they are contacting) |
| escalated | The compact banner, plus "Escalated — handoff recorded." | Mark resolved |
| resolved | Nothing on the banner (the event stays in history) | — |

- "Get help" works from the open state (D-3, 2026-10-23). The table always offered it there, but the state machine
  refused it (409), so a caregiver asking for help in the first moments of an alert saw "Failed". Escalating an open
  alert also records who acknowledged it, so the record shows it was seen.
- With several open alerts, the banner leads with the most important one (D-4, 2026-10-23): critical before urgent
  before warning, then an SOS or the child's safety tile before an engine alert, then newest. The others are listed
  under "N more alerts" and can be brought forward; every listed alert is marked seen. A newer warning can never hide
  an older critical alert.
- An engine alert raised by an SOS's own follow-up evaluation is delivered like any other (D-8). It used to be stored
  with no delivery, and later sweeps skip an alert that is already open.
- Alerts go only to people with access now (D-9): the caregiver, and therapists whose link is active and not past
  its expiry. A retry to someone whose access ended after the first attempt is not sent; it is closed as
  `failed_permanent` with "Recipient no longer has access to this child". Reminders re-read the current recipients.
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
- `shared/behavior/crisisCopy.test.ts`:
  - no ids and no "neglect" in caregiver copy;
  - a pattern alert names each pattern in plain words;
  - no title or description mentions 911 or calling;
  - every pattern id has a plain name.
- `client/src/components/CrisisBanner.test.tsx`: the full and compact banners show the line and no 911.
- `server/crisisEmail.transport.test.ts`: the email carries the line and no 911.
- `server/crisisRoutes.test.ts`: a synthetic household's alert reports `not_sent`, with no email row.
- Mutation-checked (2026-10-27): putting 911 back, dropping the pattern names, echoing an unknown id, or reporting
  `pending` for an unqueued email each fails a test.
- The reminder's at-most-once claim was probed on MemoryStorage and on Postgres (local, 2026-10-17).
- Still to come: `crisis_sos.yaml` on staging (plan 1.3), with synthetic delivery suppressed (1.3c).
