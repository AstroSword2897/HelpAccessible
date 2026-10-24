/** @vitest-environment node */
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "./storage";
import { deliverCrisisAlert, EMAIL_RETRY_ATTEMPTS, remindUnacknowledgedCrisisAlerts, sendEmailAttempt } from "./crisisAlerts";
import * as crisisEmail from "./crisisEmail";

afterEach(() => vi.restoreAllMocks());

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

async function family(storage: MemoryStorage, email = "parent@example.com") {
  const caregiver = await storage.createUser({ email, passwordHash: "x", name: "Care", role: "caregiver" });
  const child = await storage.createChildProfile({ userId: caregiver.id, name: "Kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
  return { caregiver, child };
}

describe("crisis email attempt never takes the server down (2.5, X-3)", () => {
  it("resolves, and logs, when recording the outcome fails after a send", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await family(storage);
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    vi.spyOn(storage, "updateCrisisAlertDelivery").mockRejectedValue(new Error("db down"));
    await expect(
      sendEmailAttempt({ crisisEvent: event, storage, recipientId: caregiver.id, to: caregiver.email!, childName: "Kid", payload: {} }, 1),
    ).resolves.toBeUndefined();
  });

  it("a send that succeeded is never recorded as failed (so it is not sent again)", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await family(storage);
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const update = vi.spyOn(storage, "updateCrisisAlertDelivery");
    await sendEmailAttempt({ crisisEvent: event, storage, recipientId: caregiver.id, to: caregiver.email!, childName: "Kid", payload: {} }, 1);
    expect(update.mock.calls.map((c) => c[3])).toEqual(["delivered"]);
  });
});

describe("one reminder for an unacknowledged alert (2.5, X-4)", () => {
  it("critical: none before 15 minutes, exactly one after, never twice; acknowledged alerts get none", async () => {
    const storage = new MemoryStorage();
    const { child } = await family(storage);
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const critical = await storage.insertCrisisEvent({ childId: child.id, triggerType: "child_safety_signal", severity: "critical", triggerPayload: {} });
    const t0 = new Date(critical.firedAt as Date).getTime();

    expect(await remindUnacknowledgedCrisisAlerts(storage, new Date(t0 + 14 * 60e3))).toBe(0);
    expect(await remindUnacknowledgedCrisisAlerts(storage, new Date(t0 + 16 * 60e3))).toBe(1);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ reminder: true, triggerType: "child_safety_signal" }));
    expect(await remindUnacknowledgedCrisisAlerts(storage, new Date(t0 + 30 * 60e3))).toBe(0);

    const urgent = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "urgent", triggerPayload: {} });
    await storage.updateCrisisEventStatus(urgent.id, { status: "acknowledged", acknowledgedAt: new Date(), acknowledgedBy: 1 });
    expect(await remindUnacknowledgedCrisisAlerts(storage, new Date(t0 + 2 * 3600e3))).toBe(0);
  });

  it("warning-level alerts get no reminder", async () => {
    const storage = new MemoryStorage();
    const { child } = await family(storage);
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const w = await storage.insertCrisisEvent({ childId: child.id, triggerType: "pattern_threshold", severity: "warning", triggerPayload: {} });
    expect(await remindUnacknowledgedCrisisAlerts(storage, new Date(new Date(w.firedAt as Date).getTime() + 5 * 3600e3))).toBe(0);
  });
});

describe("synthetic households (1.3c)", () => {
  it("record the alert in app but send no email", async () => {
    const storage = new MemoryStorage();
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const syn = await family(storage, "run1@synthetic.auxel.test");
    const event = await storage.insertCrisisEvent({ childId: syn.child.id, triggerType: "caregiver_sos", severity: "urgent", triggerPayload: {} });
    await deliverCrisisAlert(event, storage);
    const channels = (await storage.listCrisisAlertDeliveriesForRecipient(event.id, syn.caregiver.id)).map((d) => d.channel);
    expect(channels).toEqual(["in_app"]);
    expect(send).not.toHaveBeenCalled();
  });

  it("a real household gets in-app and email", async () => {
    const storage = new MemoryStorage();
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const real = await family(storage);
    const event = await storage.insertCrisisEvent({ childId: real.child.id, triggerType: "caregiver_sos", severity: "urgent", triggerPayload: {} });
    await deliverCrisisAlert(event, storage);
    const channels = (await storage.listCrisisAlertDeliveriesForRecipient(event.id, real.caregiver.id)).map((d) => d.channel).sort();
    expect(channels).toEqual(["email", "in_app"]);
  });
});
