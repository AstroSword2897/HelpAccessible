import type { CrisisEvent } from "@shared/schema";
import { sendCrisisAlertEmail } from "./crisisEmail";
import type { IStorage } from "./storage";

export async function deliverCrisisAlert(crisisEvent: CrisisEvent, storage: IStorage): Promise<void> {
  const child = await storage.getChildProfile(crisisEvent.childId);
  if (!child || child.userId == null) return;

  const caregiver = await storage.getUserById(child.userId);
  const therapists = await storage.getLinkedTherapistsForChild(crisisEvent.childId);

  const recipients = [
    ...(caregiver ? [caregiver] : []),
    ...therapists,
  ];

  const childName = child.name ?? "Child";
  const payload = (crisisEvent.triggerPayload ?? {}) as Record<string, unknown>;

  for (const recipient of recipients) {
    await storage.insertCrisisAlertDelivery({
      crisisEventId: crisisEvent.id,
      recipientId: recipient.id,
      channel: "in_app",
      status: "delivered",
      deliveredAt: new Date(),
    });

    if (recipient.email) {
      sendCrisisAlertEmail({
        to: recipient.email,
        childName,
        triggerType: crisisEvent.triggerType,
        severity: crisisEvent.severity,
        triggerPayload: payload,
      }).catch(async (e) => {
        console.error("[crisisAlerts] email delivery failed (non-fatal)", e);
        await storage
          .updateCrisisAlertDelivery(crisisEvent.id, recipient.id, "email", "failed", String(e))
          .catch(() => {});
      });

      await storage.insertCrisisAlertDelivery({
        crisisEventId: crisisEvent.id,
        recipientId: recipient.id,
        channel: "email",
        status: "pending",
      });
    }
  }
}
