import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage, resetStorageForTests } from "./storage";
import {
  deliverCrisisAlert,
  retryFailedCrisisEmails,
  sendEmailAttempt,
  EMAIL_RETRY_BACKOFF_MS,
} from "./crisisAlerts";
import * as crisisEmail from "./crisisEmail";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sendEmailAttempt", () => {
  beforeEach(() => resetStorageForTests());

  it("marks email failed with attemptCount 1 and lastAttemptAt on failure", async () => {
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: false });

    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "retry@example.com",
      passwordHash: "x",
      name: "C",
      role: "caregiver",
    } as any);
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
      severity: "urgent",
      triggerPayload: {},
    });
    await storage.insertCrisisAlertDelivery({
      crisisEventId: event.id,
      recipientId: caregiver.id,
      channel: "email",
      status: "pending",
      attemptCount: 0,
    });

    await sendEmailAttempt(
      {
        crisisEvent: event,
        storage,
        recipientId: caregiver.id,
        to: caregiver.email,
        childName: "Kid",
        payload: {},
      },
      1,
    );

    const rows = (storage as any).crisisAlertDeliveriesList as Array<{
      channel: string;
      status: string;
      attemptCount: number;
      lastAttemptAt: Date | null;
    }>;
    const email = rows.find((d) => d.channel === "email");
    expect(email?.status).toBe("failed");
    expect(email?.attemptCount).toBe(1);
    expect(email?.lastAttemptAt).toBeInstanceOf(Date);
  });
});

describe("retryFailedCrisisEmails", () => {
  beforeEach(() => resetStorageForTests());

  it("skips retry when backoff since lastAttemptAt has not elapsed", async () => {
    const sendSpy = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: false });

    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "backoff@example.com",
      passwordHash: "x",
      name: "C",
      role: "caregiver",
    } as any);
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
      severity: "urgent",
      triggerPayload: {},
    });

    await storage.insertCrisisAlertDelivery({
      crisisEventId: event.id,
      recipientId: caregiver.id,
      channel: "email",
      status: "failed",
      attemptCount: 1,
      lastAttemptAt: new Date(),
    });

    await retryFailedCrisisEmails(storage);
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it("retries once after backoff elapses", async () => {
    const sendSpy = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });

    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "retry2@example.com",
      passwordHash: "x",
      name: "C",
      role: "caregiver",
    } as any);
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
      severity: "urgent",
      triggerPayload: {},
    });

    const elapsed = (EMAIL_RETRY_BACKOFF_MS[1] ?? 60_000) + 1_000;
    await storage.insertCrisisAlertDelivery({
      crisisEventId: event.id,
      recipientId: caregiver.id,
      channel: "email",
      status: "failed",
      attemptCount: 1,
      lastAttemptAt: new Date(Date.now() - elapsed),
    });

    await retryFailedCrisisEmails(storage);
    await vi.waitFor(() => expect(sendSpy).toHaveBeenCalledTimes(1));
  });

  it("deliver + immediate cron sends email only once", async () => {
    const sendSpy = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: false });

    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "once@example.com",
      passwordHash: "x",
      name: "C",
      role: "caregiver",
    } as any);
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
      severity: "urgent",
      triggerPayload: {},
    });

    await deliverCrisisAlert(event, storage);
    await vi.waitFor(() => expect(sendSpy).toHaveBeenCalledTimes(1));

    await retryFailedCrisisEmails(storage);
    expect(sendSpy).toHaveBeenCalledTimes(1);
  });
});
