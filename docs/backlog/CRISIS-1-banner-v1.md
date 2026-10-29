# CRISIS-1: crisis alerts reach people and say what happened (plan 2.5)

**Status:** fixed and tested. The full required behaviour is in
[docs/crisis/CRISIS_BANNER_V1.md](../crisis/CRISIS_BANNER_V1.md).

## Defects found and fixed (2026-10-17)

| # | How bad | What went wrong | Fix |
|---|---|---|---|
| X-1 | Critical | After a child's safety alert was resolved, the child's safety tiles (including "suicide" on the mental-health board) raised **no alert for 12 hours**. After an SOS was resolved, SOS raised none for 24 hours. The child's tablet even showed "suppressed until …" | An alert a person raises is never suppressed (`crisisHumanSignal.ts`). Suppression after resolve applies only to engine alerts |
| X-2 | High | A new press while an older alert was still acknowledged or escalated (even days old) was treated as a duplicate, so nobody was told | A repeat press joins the earlier alert only if that one is unacknowledged and under 10 minutes old. Otherwise the old one is closed and a new alert goes out |
| X-3 | High | An email attempt ran unawaited. If saving its result failed, Node stopped the whole server, Talk included | `sendEmailAttempt` never throws. A failed save after a successful send does not send again |
| X-4 | High | An alert nobody opened was never followed up | One reminder email after 15 minutes (critical) or 60 minutes (urgent), sent once |
| X-5 | Medium | The sweep and email-retry jobs hid their errors | Logged as `crisis_job_failed` |
| X-6 | Medium | Alerts showed raw ids (`A_B_HIGH_CORRELATION`, `ENABLE_REGULATION_MODE`, board ids) and told parents "Critical care plan neglect". No alert said AuXel is not an emergency service | Plain words, and every alert says "AuXel is not an emergency or monitoring service." Since 2026-10-27 it never says "call 911" (owner decision), and a pattern alert names its pattern |
| X-7 | Medium | Alert and invite emails put the caregiver's SOS note and the child's name into HTML unescaped | Escaped |
| X-8 | Low | "Email: could not send (will retry)" was shown after retries had stopped | Says it could not be sent and to check the address |
| X-9 | Low | The note entered when acknowledging was accepted but not saved | Saved |
| F-2 | Policy | A linked therapist could acknowledge or resolve a family's alert | Caregiver only; others get 403 |

## Who does what
| Unit | Does |
|---|---|
| `server/crisisHumanSignal.ts` | The never-suppress rule; the repeat-press decision; suppression hours after resolve |
| `server/crisisAlerts.ts` | Delivery, retries, and the one reminder |
| `server/crisisEmail.ts` | Email content, escaped, with the not-an-emergency-service line |
| `server/registerPhase4Routes.ts` | SOS, child-signal and status-change routes (caregiver only) |
| `shared/behavior/crisisCopy.ts` | Titles, descriptions, `CRISIS_EMERGENCY_LINE` |
| Storage `listUnacknowledgedCrisisEvents`, `claimCrisisReminder` | Which alerts need a reminder; each reminder claimed once |

`server/crisisEngine.ts` is BLM-walled and was not changed. Old suppression rows for SOS and child safety signals are
left in the table and ignored; history is not rewritten.

## MAIL-1: a failed email records why it failed

**The question (2026-10-22):** do crisis emails fail because of a Mailgun API problem? I checked the local database.

**What the data showed:**
- **Mailgun sends:** 7, all password resets. 4 were accepted, 3 were synthetic test sends that were suppressed, and 0
  were rejected.
- **Delivery events:** none at all. No webhook signing key is set, so nothing after "accepted" (bounce, block, spam)
  is ever known.
- **Crisis emails:** 3 alerts, 2 delivered. The third failed for good after 4 tries, saved only as "Error: Email
  delivery failed". The provider's reason was thrown away.
- **The sending domain:** `MAILGUN_DOMAIN` is a Mailgun **sandbox** domain. A sandbox delivers only to up to five
  addresses verified in the Mailgun dashboard and refuses everyone else with HTTP 403. Production needs a verified
  sending domain, and `EMAIL_FROM` must be on it; today it is on another domain.

  This is a setting for the owner to change, not code (board row D-10).

**What changed in code:**
- **Refusals:** a Mailgun refusal is now recorded as `Mailgun HTTP <status>: <message>`, from JSON or plain-text
  replies. Before, the status or the text was dropped.
- **Timeouts:** a Mailgun request that takes over 15 seconds is abandoned and reported as failed, so the crisis retry
  takes over. Before, a hung request held up the alert indefinitely.
- **The saved reason:** a crisis delivery row now stores `Email delivery failed: <provider> <reason>: <detail>`.
  Email addresses are masked as `<email>`, and the text is at most 300 characters.
- **Unchanged:** a successful send behaves as before, and nothing new is retried.

**How we know it works:**
- **`server/mailgun.test.ts`:**
  - a 403 "Forbidden" gives `Mailgun HTTP 403: Forbidden`;
  - a 404 `{message:"Domain not found"}` gives `Mailgun HTTP 404: Domain not found`;
  - every request carries a time limit.
- **`server/crisisAlerts.test.ts`:** a failed send stores the reason with the address masked.
- **Mutation checks:** reverting any of these changes fails its test.
