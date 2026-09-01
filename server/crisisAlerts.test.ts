/** @vitest-environment node */
import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "./storage";
import { EMAIL_RETRY_ATTEMPTS, sendEmailAttempt } from "./crisisAlerts";
import * as crisisEmail from "./crisisEmail";

describe("crisis email delivery failure", () => {
  it("marks failed_permanent after final retry attempt", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "care@example.com",
      passwordHash: "x",
      name: "Care",
      role: "caregiver",
    });
    const child = await storage.createChildProfile({
      userId: caregiver.id,
      name: "Kid",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    const event = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "critical",
      triggerPayload: {},
    });
    await storage.insertCrisisAlertDelivery({
      crisisEventId: event.id,
      recipientId: caregiver.id,
      channel: "email",
      status: "pending",
      attemptCount: 0,
    });

    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: false });

    await sendEmailAttempt(
      {
        crisisEvent: event,
        storage,
        recipientId: caregiver.id,
        to: caregiver.email!,
        childName: child.name,
        payload: {},
      },
      EMAIL_RETRY_ATTEMPTS,
    );

    const deliveries = await storage.listCrisisAlertDeliveriesForRecipient(event.id, caregiver.id);
    const email = deliveries.find((d) => d.channel === "email");
    expect(email?.status).toBe("failed_permanent");
  });
});
