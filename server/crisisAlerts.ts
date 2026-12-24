import type { CrisisEvent, CrisisSeverity } from "@shared/schema";
import { sendCrisisAlertEmail } from "./crisisEmail";
import { recordCrisisAlertDelivery } from "./observability/metrics";
import { logger } from "./log";
import { isSyntheticEmail } from "@shared/synthetics/email";
import type { IStorage } from "./storage";

export const EMAIL_RETRY_ATTEMPTS = 4;
export const EMAIL_RETRY_BACKOFF_MS = [0, 60_000, 300_000, 1_800_000];

type EmailAttemptContext = {
  crisisEvent: CrisisEvent;
  storage: IStorage;
  recipientId: number;
  to: string;
  childName: string;
  payload: Record<string, unknown>;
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
    });
    // MAIL-1: keep the provider's reason (masked, bounded), not just "failed".
    return result.ok ? null : `Email delivery failed: ${result.failure ?? "unknown reason"}`;
  } catch (e) {
    return String(e);
  }
}

async function recordAttempt(ctx: EmailAttemptContext, attempt: number, recordedAt: Date, sendError: string | null) {
  const { crisisEvent, storage, recipientId } = ctx;
  if (sendError === null) {
    await storage.updateCrisisAlertDelivery(crisisEvent.id, recipientId, "email", "delivered", undefined, attempt, recordedAt);
    // Delivery success and fired → delivered latency: what the Phase 0 baseline is measured on.
    recordCrisisAlertDelivery({
      channel: "email",
      outcome: "delivered",
      attempt,
      latencyMs: recordedAt.getTime() - new Date(crisisEvent.firedAt).getTime(),
    });
    return;
  }
  const isFinal = attempt >= EMAIL_RETRY_ATTEMPTS;
  recordCrisisAlertDelivery({ channel: "email", outcome: isFinal ? "failed_permanent" : "failed", attempt });
  await storage.updateCrisisAlertDelivery(
    crisisEvent.id,
    recipientId,
    "email",
    isFinal ? "failed_permanent" : "failed",
    sendError,
    attempt,
    recordedAt,
  );
  if (isFinal) {
    logger.error(
      { crisisEventId: crisisEvent.id, recipientId, attempt, event_type: "crisis_delivery_failed_permanent" },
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

export async function deliverCrisisAlert(crisisEvent: CrisisEvent, storage: IStorage): Promise<void> {
  const found = await crisisRecipients(crisisEvent, storage);
  if (!found) return;
  const { childName, recipients, synthetic } = found;
  const payload = (crisisEvent.triggerPayload ?? {}) as Record<string, unknown>;
  if (synthetic) logSyntheticSuppressed(crisisEvent, "alert");

  for (const recipient of recipients) {
    await storage.insertCrisisAlertDelivery({
      crisisEventId: crisisEvent.id,
      recipientId: recipient.id,
      channel: "in_app",
      status: "pending",
      attemptCount: 0,
    });

    if (recipient.email && !synthetic) {
      await storage.insertCrisisAlertDelivery({
        crisisEventId: crisisEvent.id,
        recipientId: recipient.id,
        channel: "email",
        status: "pending",
        attemptCount: 0,
      });

      void sendEmailAttempt(
        {
          crisisEvent,
          storage,
          recipientId: recipient.id,
          to: recipient.email,
          childName,
          payload,
        },
        1,
      );
    }
  }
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
    const result = await sendCrisisAlertEmail({
      to: recipient.email,
      childName: found.childName,
      triggerType: event.triggerType,
      severity: event.severity,
      triggerPayload: payload,
      reminder: true,
    }).catch((e: unknown) => ({ ok: false, detail: String(e) }));
    if (!result.ok) {
      logger.error(
        { crisisEventId: event.id, recipientId: recipient.id, event_type: "crisis_reminder_failed" },
        "crisis reminder email could not be sent",
      );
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

    // D-9: retry only to someone who still has access (a link revoked or expired since the first attempt does not).
    const current = await crisisRecipients(event, storage);
    if (!current?.recipients.some((r) => r.id === row.recipientId)) {
      await storage.updateCrisisAlertDelivery(
        event.id,
        row.recipientId,
        "email",
        "failed_permanent",
        "Recipient no longer has access to this child",
        attemptCount,
        new Date(),
      );
      continue;
    }

    // READY-1 §2: only the runner that claims this attempt sends it; any other instance skips the row.
    if (!(await storage.claimCrisisEmailRetry(row.crisisEventId, row.recipientId, attemptCount, new Date()))) continue;

    const payload = (event.triggerPayload ?? {}) as Record<string, unknown>;
    void sendEmailAttempt(
      {
        crisisEvent: event,
        storage,
        recipientId: recipient.id,
        to: recipient.email,
        childName: child.name ?? "Child",
        payload,
      },
      attemptCount + 1,
    );
  }
}
