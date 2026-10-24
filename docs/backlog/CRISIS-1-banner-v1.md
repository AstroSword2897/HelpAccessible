# CRISIS-1: crisis banner and alerts behave as specified (plan 2.5)

The intended behaviour is in [docs/crisis/CRISIS_BANNER_V1.md](../crisis/CRISIS_BANNER_V1.md).

## Defects found and fixed (2026-10-17)

| # | Severity | What happened | Fix |
|---|---|---|---|
| X-1 | Critical | After any child safety alert was resolved, the child's safety tiles (including "suicide" on the mental-health board) raised **no alert for 12 hours**. After an SOS was resolved, SOS raised none for 24 hours. The response said "suppressed until <ISO time>", and the child's tablet showed it | Human-initiated triggers are never suppressed (`crisisHumanSignal.ts`); resolve creates suppression only for engine triggers |
| X-2 | High | A new press while an older alert was still acknowledged or escalated (even days old) was treated as a duplicate: nobody was told | A repeat press joins only a recent (< 10 min) unacknowledged alert; otherwise the old one is closed as superseded and a new alert goes out |
| X-3 | High | An email attempt runs without being awaited. If recording its outcome failed (a database blip), the rejection had no handler, and Node stops the process: the whole server, Talk included | `sendEmailAttempt` never rejects; send and record are separate, so a record failure after a successful send does not re-send |
| X-4 | High | An unacknowledged alert was never followed up: an unseen child safety signal stayed unseen | One reminder email after 15 min (critical) or 60 min (urgent), claimed atomically |
| X-5 | Medium | The sweep and email-retry jobs swallowed their errors (`.catch(() => {})`) | Logged as `crisis_job_failed` |
| X-6 | Medium | Alert copy showed raw ids (`A_B_HIGH_CORRELATION`, `ENABLE_REGULATION_MODE`, board ids) and told parents "Critical care plan neglect"; no alert said AuXel is not an emergency service | Plain copy; emergency line on the banner and in every email |
| X-7 | Medium | Alert and invite emails put the caregiver's SOS note and the child's name into HTML unescaped | Escaped |
| X-8 | Low | "Email: could not send (will retry)" was shown after retries had stopped | `failed_permanent` says it could not be sent and to check the address |
| X-9 | Low | The acknowledge note was accepted but not saved | Saved on the event |
| F-2 | Policy | A linked therapist could acknowledge or resolve a family's alert | Caregiver only (403 for others); recorded in the spec |

## Responsibilities
| Unit | Does |
|---|---|
| `server/crisisHumanSignal.ts` | Never-suppress rule; repeat-press decision (`claimHumanAlertSlot`); suppression hours after resolve |
| `server/crisisAlerts.ts` | Delivery, retry, and the one reminder (`remindUnacknowledgedCrisisAlerts`) |
| `server/crisisEmail.ts` | Email content, escaped, with the emergency line |
| `server/registerPhase4Routes.ts` | SOS, child-signal and transition routes; caregiver-only transitions |
| `shared/behavior/crisisCopy.ts` | Titles, descriptions, `CRISIS_EMERGENCY_LINE` |
| Storage `listUnacknowledgedCrisisEvents`, `claimCrisisReminder` | Reminder candidates; at-most-once claim (Postgres: a conditional jsonb update) |

`server/crisisEngine.ts` is BLM-walled and unchanged.

## Not changed
Existing suppression rows for `caregiver_sos` and `child_safety_signal` stay in the table and are now ignored (no
historical rewrite).
