# D-19 (rest): every crisis email has a delivery record, and the crisis jobs can be watched

**Board row:** D-19 ("Crisis side effects: claim retries, reminders as rows, failures before a row, job alerts").
**Part 1, done:** a retry is claimed before it is sent (READY-1 §2), so two runners never send the same email twice.
**This ticket:** the other three parts. Milestone M0 (release-critical) of the V1 master plan.

## 1. The problems, found in `server/crisisAlerts.ts` on main (513ba8b9)

1. **A reminder has no delivery record.**
   - `remindUnacknowledgedCrisisAlerts` claims the alert (`reminderSentAt`) and sends one email per recipient.
   - When a reminder email fails, it is only logged (`crisis_reminder_failed`). Nothing retries it, it is not
     counted in `crisis.alert.delivery`, and no alert rule sees it.
   - The claim is already used up, so the reminder is never tried again.
   - **Effect:** a critical alert nobody opened can lose its one reminder with no trace except a log line.
2. **A failure before the record exists loses the alert for the remaining recipients.**
   - `deliverCrisisAlert` loops over the recipients and awaits `insertCrisisAlertDelivery` for each one.
   - If one insert throws (a dropped connection, for example), the loop stops. Later recipients get no in-app row,
     no email row and no email.
   - The retry job only reads existing rows, so nothing ever sends those emails.
3. **The crisis jobs can fail or stop without an alert.**
   - The sweep, email retry and reminder jobs only log on failure (`crisis_job_failed`).
   - No counter records a run or a failure, so no alert rule can tell "no crises" from "the job stopped".

## 2. Intended behaviour

### 2.1 A reminder is a delivery like any other
- **New delivery channel `email_reminder`.** Each reminder email gets its own row in `crisis_alert_deliveries`
  (recipient, status, attempt count), next to the alert's `in_app` and `email` rows.
- **Same sending path as the first email.** It uses `sendEmailAttempt` with `reminder: true`, so the result is recorded
  and counted (`crisis.alert.delivery{channel="email_reminder"}`).
- **Same retries.** The retry job retries failed `email_reminder` rows with the same backoff, attempt limit and claim
  as `email` rows. It re-checks access (D-9) before a retry, and a retry is still a reminder.
- **Same alerting.** A reminder that fails every attempt becomes `failed_permanent`, which fires the existing
  `CrisisAlertDeliveryFailedPermanent` alert.
- **Unchanged:**
  - one reminder per alert (the `reminderSentAt` claim);
  - the waits (critical 15 minutes, urgent 60 minutes, warning none);
  - synthetic households get no email.
- **What the caregiver sees is unchanged.** The banner's "Email:" line still reads the `email` row only.

### 2.2 One recipient's failure never stops the others, and a missing record is repaired
- **Each recipient is handled on its own.** In `deliverCrisisAlert`, a failure for one recipient is logged
  (`crisis_delivery_row_failed`, with event and recipient ids, never an address) and counted. The loop goes on to the
  next recipient.
- **A repair pass runs with the retry job, every 5 minutes.** It covers unacknowledged alerts fired in the last 24
  hours. For each current recipient (the same list `deliverCrisisAlert` uses, so revoked or expired therapists are
  excluded):
  - **No `in_app` row:** create it as `pending`.
  - **The recipient has an email, the household isn't synthetic, and there's no `email` row:** create it as
    `pending` and send attempt 1 straight away, exactly as `deliverCrisisAlert` does.
  - **Why not `failed` for the retry job to pick up:** the banner would show "Email: failed" for up to 5 minutes
    for an email that was never tried.
- **One row per recipient and channel.** A unique index on `(crisis_event_id, recipient_id, channel)` stops two
  repair runners, or a repair and a slow first delivery, from creating duplicates.
  - The new storage call `insertCrisisAlertDeliveryIfMissing` returns whether it created the row.
  - **Only the runner that created the row sends the email,** so a race never sends twice.
- **Older or acknowledged alerts are left alone.** Someone has already opened an acknowledged alert, and the window
  is limited to 24 hours.

### 2.3 The crisis jobs are counted and alerted on
- **New counter `crisis.job.runs`** with `job` = `sweep` | `email_retry` | `reminder` | `delivery_repair` and
  `outcome` = `ok` | `error`.
- **New counter `crisis.delivery.row_failed`:** a delivery record could not be written.
- **New alert rules** (`deploy/observability/prometheus-rules.yml`, with promtool tests):
  - **`CrisisJobFailing`** (critical): any crisis job error in 15 minutes. It also catches the first error ever.
  - **`CrisisEmailRetrySilent`** (critical): no `email_retry` run in 30 minutes while the API is serving requests.
    The job runs every 5 minutes, so 30 minutes means it has stopped.
  - **`CrisisDeliveryRowFailed`** (critical): any delivery record failed to write in 15 minutes.
- Each rule has a runbook entry in `deploy/runbooks/alerts.md`.

## 3. Database change: migration 094 (additive, with a down file)
- **Channel check widened** to `in_app`, `email` and `email_reminder`.
- **Unique index** `crisis_alert_deliveries_event_recipient_channel_uq` on `(crisis_event_id, recipient_id,
  channel)`.
- **Preflight check.** If duplicates already exist, the migration stops with a message that names the query to find
  them. It never deletes data.
- **Re-runnable:** a second run changes nothing.
- **Down file:** removes the index and restores the two-value check. It refuses if `email_reminder` rows exist, and
  says so.
- **Drizzle schema** gets the same unique index, so the schema check stays in step (F-24, D5).
- **Order with #333:** 090 restores the two-value check, and 094 widens it afterwards. Numbered order keeps that
  correct.

## 4. Tests (written first; they must fail on main)
- **Reminder:**
  - each recipient gets an `email_reminder` row;
  - a failed reminder is `failed`, is counted, and is retried by the retry job with `reminder: true`;
  - after the attempt limit it is `failed_permanent`;
  - synthetic households get no row and no email;
  - a revoked therapist's reminder retry is refused (D-9);
  - the banner's email status ignores reminder rows.
- **Failure before the row:**
  - when one recipient's insert throws, the next recipient still gets their rows and email;
  - the repair pass creates the missing rows and sends the email once (attempt 1); a second pass sends nothing;
  - the repair pass creates nothing for acknowledged alerts, alerts older than 24 hours, removed recipients or
    synthetic households;
  - two repair passes at once create one row (Postgres system test).
- **Counters:** each job records `ok` or `error`; the row-failure counter goes up.
- **Alert rules:** promtool unit tests for each rule, firing and not firing.
- **Migration:** apply, re-run unchanged, down and up again on the test Postgres; the preflight stops on a
  duplicate.
- **Mutation checks:**
  - remove the per-recipient catch;
  - skip the repair;
  - drop `reminder: true` on retry;
  - let reminders bypass the record;
  - remove the access re-check;
  - widen the repair window to acknowledged alerts.

## 5. Out of scope
- Crisis detection and `crisisEngine.ts` (walled): not touched.
- The banner (board 2.5): checked separately against `docs/crisis/CRISIS_BANNER_V1.md`.
- New notification channels (SMS, push).
