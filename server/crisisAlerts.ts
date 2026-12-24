import type { CrisisEvent, CrisisSeverity } from "@shared/schema";
import { sendCrisisAlertEmail } from "./crisisEmail";
import { recordCrisisAlertDelivery, recordCrisisDeliveryRowFailed } from "./observability/metrics";
import { logger } from "./log";
import { isSyntheticEmail } from "@shared/synthetics/email";
import type { IStorage } from "./storage";
import type { CrisisEmailChannel } from "./storage/types";

export const EMAIL_RETRY_ATTEMPTS = 4;
export const EMAIL_RETRY_BACKOFF_MS = [0, 60_000, 300_000, 1_800_000];

type EmailAttemptContext = {
  crisisEvent: CrisisEvent;
  storage: IStorage;
  recipientId: number;
  to: string;
  childName: string;
  payload: Record<string, unknown>;
  /** D-19: `email_reminder` sends the reminder wording and records on the reminder's own row. Default `email`. */
  channel?: CrisisEmailChannel;
};

/**
 * One email attempt, recorded. Never rejects: callers fire it without awaiting, and an unhandled rejection would
 * stop the whole server (Talk included). The send and the record are separate, so a failed status write after a
 * successful send is logged, not recorded as a failed send (which would email the recipient again).
 */
export async function sendEmailAttempt(ctx: EmailAttemptContext, attempt: number): Promise<void> {
  const { crisisEvent, recipientId } = ctx;
  const attemptedAt = new Date();
  const sendError = await trySend(ctx);
  // Delivered is when the provider accepted the email, so the provider's own time is part of the
  // fired-to-delivered latency (AUX-95). A failed attempt keeps the time it was made.
  const recordedAt = sendError === null ? new Date() : attemptedAt;
  try {
    await recordAttempt(ctx, attempt, recordedAt, sendError);
  } catch (e) {
    logger.error(
      {
        err: e instanceof Error ? e.message : String(e),
        crisisEventId: crisisEvent.id,
        recipientId,
        attempt,
        sent: sendError === null,
        event_type: "crisis_delivery_record_failed",
      },
      "crisis email attempt could not be recorded",
    );
  }
}

/** null when the email was accepted for delivery; otherwise the reason. */
async function trySend(ctx: EmailAttemptContext): Promise<string | null> {
  try {
    const result = await sendCrisisAlertEmail({
      to: ctx.to,
      childName: ctx.childName,
      triggerType: ctx.crisisEvent.triggerType,
      severity: ctx.crisisEvent.severity,
      triggerPayload: ctx.payload,
      ...(ctx.channel === "email_reminder" ? { reminder: true } : {}),
    });
    // MAIL-1: keep the provider's reason (masked, bounded), not just "failed".
    return result.ok ? null : `Email delivery failed: ${result.failure ?? "unknown reason"}`;
  } catch (e) {
    return String(e);
  }
}

async function recordAttempt(ctx: EmailAttemptContext, attempt: number, recordedAt: Date, sendError: string | null) {
  const { crisisEvent, storage, recipientId } = ctx;
  const channel = ctx.channel ?? "email";
  if (sendError === null) {
    await storage.updateCrisisAlertDelivery(crisisEvent.id, recipientId, channel, "delivered", undefined, attempt, recordedAt);
    // Delivery success and fired → delivered latency: what the Phase 0 baseline is measured on.
    recordCrisisAlertDelivery({
      channel,
      outcome: "delivered",
      attempt,
      latencyMs: recordedAt.getTime() - new Date(crisisEvent.firedAt).getTime(),
    });
    return;
  }
  const isFinal = attempt >= EMAIL_RETRY_ATTEMPTS;
  recordCrisisAlertDelivery({ channel, outcome: isFinal ? "failed_permanent" : "failed", attempt });
  await storage.updateCrisisAlertDelivery(
    crisisEvent.id,
    recipientId,
    channel,
    isFinal ? "failed_permanent" : "failed",
    sendError,
    attempt,
    recordedAt,
  );
  if (isFinal) {
    logger.error(
      { crisisEventId: crisisEvent.id, recipientId, attempt, channel, event_type: "crisis_delivery_failed_permanent" },
      "crisis email delivery failed permanently",
    );
  }
}

/**
 * The child's caregiver and linked therapists: everyone an alert for this child goes to. `synthetic` marks a
 * synthetic-monitoring household (plan 1.3c): its alerts are recorded and shown in app, but no email is sent.
 */
async function crisisRecipients(crisisEvent: CrisisEvent, storage: IStorage) {
  const child = await storage.getChildProfile(crisisEvent.childId);
  if (!child || child.userId == null) return null;
  const caregiver = await storage.getUserById(child.userId);
  const therapists = await storage.getLinkedTherapistsForChild(crisisEvent.childId);
  const synthetic =
    caregiver != null &&
    (isSyntheticEmail(caregiver.email) || (await storage.getSyntheticAccountByUserId(caregiver.id)) != null);
  return { childName: child.name ?? "Child", recipients: [...(caregiver ? [caregiver] : []), ...therapists], synthetic };
}

function logSyntheticSuppressed(crisisEvent: CrisisEvent, kind: "alert" | "reminder"): void {
  logger.info(
    { crisisEventId: crisisEvent.id, kind, event_type: "crisis_delivery_suppressed_synthetic" },
    "crisis email not sent: synthetic household",
  );
}

type Recipients = NonNullable<Awaited<ReturnType<typeof crisisRecipients>>>;
type Recipient = Recipients["recipients"][number];

function logRowFailed(crisisEvent: CrisisEvent, recipientId: number, err: unknown): void {
  recordCrisisDeliveryRowFailed();
  logger.error(
    {
      err: err instanceof Error ? err.message : String(err),
      crisisEventId: crisisEvent.id,
      recipientId,
      event_type: "crisis_delivery_row_failed",
    },
    "crisis delivery record could not be written",
  );
}

/**
 * D-19: one recipient's in-app and email records, each created only if missing. Only the caller that creates the
 * email record sends attempt 1, so the first delivery and a repair pass never both send. Never throws: a failure is
 * logged and counted, and the repair pass recreates what is missing. Returns how many records it created.
 */
async function ensureRecipientDeliveries(crisisEvent: CrisisEvent, storage: IStorage, found: Recipients, recipient: Recipient) {
  let created = 0;
  try {
    const base = { crisisEventId: crisisEvent.id, recipientId: recipient.id, status: "pending" as const, attemptCount: 0 };
    if (await storage.insertCrisisAlertDeliveryIfMissing({ ...base, channel: "in_app" })) created++;
    if (!recipient.email || found.synthetic) return created;
    if (!(await storage.insertCrisisAlertDeliveryIfMissing({ ...base, channel: "email" }))) return created;
    created++;
    void sendEmailAttempt(
      {
        crisisEvent,
        storage,
        recipientId: recipient.id,
        to: recipient.email,
        childName: found.childName,
        payload: (crisisEvent.triggerPayload ?? {}) as Record<string, unknown>,
      },
      1,
    );
  } catch (err) {
    logRowFailed(crisisEvent, recipient.id, err);
  }
  return created;
}

export async function deliverCrisisAlert(crisisEvent: CrisisEvent, storage: IStorage): Promise<void> {
  const found = await crisisRecipients(crisisEvent, storage);
  if (!found) return;
  if (found.synthetic) logSyntheticSuppressed(crisisEvent, "alert");
  for (const recipient of found.recipients) {
    await ensureRecipientDeliveries(crisisEvent, storage, found, recipient);
  }
}

/** D-19: how far back the repair pass looks. Older alerts have long had their records or been handled by hand. */
export const DELIVERY_REPAIR_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * D-19: recreates missing delivery records for unacknowledged alerts fired in the last 24 hours, for the alert's
 * current recipients (a revoked or expired therapist is not one), and sends the first email for any email record it
 * creates. Runs with the retry job. Returns how many records it created.
 */
export async function repairMissingCrisisDeliveries(storage: IStorage, now: Date = new Date()): Promise<number> {
  const since = now.getTime() - DELIVERY_REPAIR_WINDOW_MS;
  const open = await storage.listUnacknowledgedCrisisEvents(now);
  let created = 0;
  for (const event of open) {
    if (new Date(event.firedAt).getTime() < since) continue;
    try {
      const found = await crisisRecipients(event, storage);
      if (!found) continue;
      for (const recipient of found.recipients) {
        created += await ensureRecipientDeliveries(event, storage, found, recipient);
      }
    } catch (err) {
      logger.error(
        { err: err instanceof Error ? err.message : String(err), crisisEventId: event.id, event_type: "crisis_delivery_repair_failed" },
        "crisis delivery repair failed for one alert",
      );
    }
  }
  return created;
}

/**
 * 2.5: how long an alert may stay unacknowledged before one reminder goes out. Warning-level alerts get none
 * (they stay on the banner). Child safety signals and SOS are critical or urgent, so they are always reminded.
 */
export const REMINDER_AFTER_MS: Record<CrisisSeverity, number | null> = {
  critical: 15 * 60 * 1000,
  urgent: 60 * 60 * 1000,
  warning: null,
};
const SHORTEST_REMINDER_MS = 15 * 60 * 1000;

/**
 * Sends one reminder email for each alert still unacknowledged past its severity's wait. Each alert is claimed
 * first (crisis_events.trigger_payload.reminderSentAt), so it is reminded at most once. Returns how many were sent.
 */
export async function remindUnacknowledgedCrisisAlerts(storage: IStorage, now: Date = new Date()): Promise<number> {
  const candidates = await storage.listUnacknowledgedCrisisEvents(new Date(now.getTime() - SHORTEST_REMINDER_MS));
  let reminded = 0;
  for (const event of candidates) {
    const wait = REMINDER_AFTER_MS[event.severity as CrisisSeverity];
    if (wait == null || now.getTime() - new Date(event.firedAt).getTime() < wait) continue;
    if (!(await storage.claimCrisisReminder(event.id, now))) continue;
    await sendReminderEmails(event, storage);
    reminded++;
  }
  return reminded;
}

/**
 * D-19: each reminder email gets its own `email_reminder` record and goes through the same recorded, retried,
 * counted attempt as the first email. A failure for one recipient never stops the others.
 */
async function sendReminderEmails(event: CrisisEvent, storage: IStorage): Promise<void> {
  const found = await crisisRecipients(event, storage);
  if (!found) return;
  if (found.synthetic) {
    logSyntheticSuppressed(event, "reminder");
    return;
  }
  const payload = (event.triggerPayload ?? {}) as Record<string, unknown>;
  for (const recipient of found.recipients) {
    if (!recipient.email) continue;
    try {
      const created = await storage.insertCrisisAlertDeliveryIfMissing({
        crisisEventId: event.id,
        recipientId: recipient.id,
        channel: "email_reminder",
        status: "pending",
        attemptCount: 0,
      });
      if (!created) continue;
      void sendEmailAttempt(
        {
          crisisEvent: event,
          storage,
          recipientId: recipient.id,
          to: recipient.email,
          childName: found.childName,
          payload,
          channel: "email_reminder",
        },
        1,
      );
    } catch (err) {
      logRowFailed(event, recipient.id, err);
    }
  }
}

export async function retryFailedCrisisEmails(storage: IStorage): Promise<void> {
  const failed = await storage.listFailedCrisisEmailDeliveries();
  const now = Date.now();

  for (const row of failed) {
    // The attempt as listed: the claim and the send use this, never a value read later.
    const attemptCount = row.attemptCount;
    if (attemptCount >= EMAIL_RETRY_ATTEMPTS) continue;

    const lastAttempt = row.lastAttemptAt ? new Date(row.lastAttemptAt).getTime() : 0;
    const backoff = EMAIL_RETRY_BACKOFF_MS[attemptCount] ?? 60_000;
    if (now - lastAttempt < backoff) continue;

    const event = await storage.getCrisisEvent(row.crisisEventId);
    if (!event) continue;

    const child = await storage.getChildProfile(event.childId);
    const recipient = await storage.getUserById(row.recipientId);
    if (!child || !recipient?.email) continue;

    // D-19: a reminder row is retried as a reminder, on its own record.
    const channel: CrisisEmailChannel = row.channel === "email_reminder" ? "email_reminder" : "email";

    // D-9: retry only to someone who still has access (a link revoked or expired since the first attempt does not).
    const current = await crisisRecipients(event, storage);
    if (!current?.recipients.some((r) => r.id === row.recipientId)) {
      await storage.updateCrisisAlertDelivery(
        event.id,
        row.recipientId,
        channel,
        "failed_permanent",
        "Recipient no longer has access to this child",
        attemptCount,
        new Date(),
      );
      continue;
    }

    // READY-1 §2: only the runner that claims this attempt sends it; any other instance skips the row.
    if (!(await storage.claimCrisisEmailRetry(row.crisisEventId, row.recipientId, attemptCount, new Date(), channel))) continue;

    const payload = (event.triggerPayload ?? {}) as Record<string, unknown>;
    void sendEmailAttempt(
      {
        crisisEvent: event,
        storage,
        recipientId: recipient.id,
        to: recipient.email,
        childName: child.name ?? "Child",
        payload,
        channel,
      },
      attemptCount + 1,
    );
  }
}
