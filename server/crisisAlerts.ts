import type { CrisisEvent } from "@shared/schema";
import { sendCrisisAlertEmail } from "./crisisEmail";
import { recordCrisisAlertDelivery } from "./observability/metrics";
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

export async function sendEmailAttempt(ctx: EmailAttemptContext, attempt: number): Promise<void> {
  const { crisisEvent, storage, recipientId, to, childName, payload } = ctx;
  const now = new Date();

  try {
    const result = await sendCrisisAlertEmail({
      to,
      childName,
      triggerType: crisisEvent.triggerType,
      severity: crisisEvent.severity,
      triggerPayload: payload,
    });
    if (!result.ok) throw new Error("Email delivery failed");

    await storage.updateCrisisAlertDelivery(
      crisisEvent.id,
      recipientId,
      "email",
      "delivered",
      undefined,
      attempt,
      now,
    );
    // Delivery success and fired → delivered latency: what the Phase 0 baseline is measured on.
    recordCrisisAlertDelivery({
      channel: "email",
      outcome: "delivered",
      attempt,
      latencyMs: now.getTime() - new Date(crisisEvent.firedAt).getTime(),
    });
  } catch (e) {
    const lastError = String(e);
    const isFinal = attempt >= EMAIL_RETRY_ATTEMPTS;
    recordCrisisAlertDelivery({ channel: "email", outcome: isFinal ? "failed_permanent" : "failed", attempt });
    await storage.updateCrisisAlertDelivery(
      crisisEvent.id,
      recipientId,
      "email",
      isFinal ? "failed_permanent" : "failed",
      lastError,
      attempt,
      now,
    );
    if (isFinal) {
      console.error("[crisisAlerts] email delivery failed permanently", lastError);
    }
  }
}

export async function deliverCrisisAlert(crisisEvent: CrisisEvent, storage: IStorage): Promise<void> {
  const child = await storage.getChildProfile(crisisEvent.childId);
  if (!child || child.userId == null) return;

  const caregiver = await storage.getUserById(child.userId);
  const therapists = await storage.getLinkedTherapistsForChild(crisisEvent.childId);
  const recipients = [...(caregiver ? [caregiver] : []), ...therapists];

  const childName = child.name ?? "Child";
  const payload = (crisisEvent.triggerPayload ?? {}) as Record<string, unknown>;

  for (const recipient of recipients) {
    await storage.insertCrisisAlertDelivery({
      crisisEventId: crisisEvent.id,
      recipientId: recipient.id,
      channel: "in_app",
      status: "pending",
      attemptCount: 0,
    });

    if (recipient.email) {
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

export async function retryFailedCrisisEmails(storage: IStorage): Promise<void> {
  const failed = await storage.listFailedCrisisEmailDeliveries();
  const now = Date.now();

  for (const row of failed) {
    if (row.attemptCount >= EMAIL_RETRY_ATTEMPTS) continue;

    const lastAttempt = row.lastAttemptAt ? new Date(row.lastAttemptAt).getTime() : 0;
    const backoff = EMAIL_RETRY_BACKOFF_MS[row.attemptCount] ?? 60_000;
    if (now - lastAttempt < backoff) continue;

    const event = await storage.getCrisisEvent(row.crisisEventId);
    if (!event) continue;

    const child = await storage.getChildProfile(event.childId);
    const recipient = await storage.getUserById(row.recipientId);
    if (!child || !recipient?.email) continue;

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
      row.attemptCount + 1,
    );
  }
}
