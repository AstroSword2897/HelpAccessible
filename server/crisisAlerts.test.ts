/** @vitest-environment node */
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "./storage";
import { deliverCrisisAlert, EMAIL_RETRY_ATTEMPTS, remindUnacknowledgedCrisisAlerts, retryFailedCrisisEmails, sendEmailAttempt } from "./crisisAlerts";
import * as crisisEmail from "./crisisEmail";
import * as metrics from "./observability/metrics";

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

describe("a failed crisis email records the provider's reason (MAIL-1)", () => {
  const originalEnv = { ...process.env };
  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("stores Mailgun's refusal, with the recipient address masked", async () => {
    process.env.MAILGUN_API_KEY = "key-test";
    process.env.MAILGUN_DOMAIN = "sandbox0123456789abcdef.mailgun.org";
    process.env.EMAIL_FROM = "AuXel <noreply@sandbox0123456789abcdef.mailgun.org>";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "parent@example.com is not an authorized recipient of this sandbox domain" }), { status: 403 }),
    );
    const storage = new MemoryStorage();
    const { caregiver, child } = await family(storage, "parent@example.com");
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    await storage.insertCrisisAlertDelivery({ crisisEventId: event.id, recipientId: caregiver.id, channel: "email", status: "pending", attemptCount: 0 });

    await sendEmailAttempt({ crisisEvent: event, storage, recipientId: caregiver.id, to: caregiver.email!, childName: child.name, payload: {} }, 1);

    // The stored row itself (the list API returns only channel and status).
    const rows = (storage as unknown as { crisisAlertDeliveriesList: { crisisEventId: number; channel: string; status: string; failureReason: string | null }[] })
      .crisisAlertDeliveriesList;
    const email = rows.find((d) => d.crisisEventId === event.id && d.channel === "email");
    expect(email?.status).toBe("failed");
    expect(email?.failureReason).toBe(
      "Email delivery failed: mailgun provider_rejected: Mailgun HTTP 403: <email> is not an authorized recipient of this sandbox domain",
    );
    expect(email?.failureReason).not.toContain("parent@example.com");
  });
});

// D-9 (1.7a audit F-A): someone whose access to the child has ended never receives the child's alert.
describe("crisis alerts go only to people who currently have access", () => {
  const rows = (s: MemoryStorage) =>
    (s as unknown as { crisisAlertDeliveriesList: { crisisEventId: number; recipientId: number; channel: string; status: string; failureReason: string | null }[] })
      .crisisAlertDeliveriesList;
  const links = (s: MemoryStorage) =>
    (s as unknown as { therapistChildLinksList: { therapistId: number; childId: number; status: string }[] }).therapistChildLinksList;

  async function withTherapists(storage: MemoryStorage) {
    const { caregiver, child } = await family(storage);
    const current = await storage.createUser({ email: "current@example.com", passwordHash: "x", name: "T1", role: "therapist" });
    const expired = await storage.createUser({ email: "expired@example.com", passwordHash: "x", name: "T2", role: "therapist" });
    await storage.createTherapistChildLink({ therapistId: current.id, childId: child.id, caregiverId: caregiver.id, inviteId: 1, expiresAt: new Date(Date.now() + 86_400_000) });
    await storage.createTherapistChildLink({ therapistId: expired.id, childId: child.id, caregiverId: caregiver.id, inviteId: 2, expiresAt: new Date(Date.now() - 86_400_000) });
    return { caregiver, child, current, expired };
  }

  it("an expired link gets no delivery and no email; the caregiver and a current therapist do", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child, current, expired } = await withTherapists(storage);
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });

    await deliverCrisisAlert(event, storage);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));

    const recipients = new Set(rows(storage).filter((r) => r.crisisEventId === event.id).map((r) => r.recipientId));
    expect(recipients).toEqual(new Set([caregiver.id, current.id]));
    expect(send.mock.calls.map((c) => c[0].to).sort()).toEqual(["current@example.com", "parent@example.com"]);
    expect(recipients.has(expired.id)).toBe(false);
  });

  it("a retry to a therapist whose link was revoked after the first attempt is not sent, and is closed", async () => {
    const storage = new MemoryStorage();
    const { child, current } = await withTherapists(storage);
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    await storage.insertCrisisAlertDelivery({ crisisEventId: event.id, recipientId: current.id, channel: "email", status: "failed", attemptCount: 1, lastAttemptAt: new Date(0) });
    links(storage).find((l) => l.therapistId === current.id)!.status = "revoked";
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });

    await retryFailedCrisisEmails(storage);

    expect(send).not.toHaveBeenCalled();
    const row = rows(storage).find((r) => r.crisisEventId === event.id && r.recipientId === current.id)!;
    expect(row.status).toBe("failed_permanent");
    expect(row.failureReason).toBe("Recipient no longer has access to this child");
  });
});

// READY-1 §2: every instance runs the retry; only the runner that claims an attempt sends it.
describe("a crisis email retry is sent once (READY-1 §2)", () => {
  async function failedDelivery(storage: MemoryStorage, attemptCount: number, lastAttemptAt: Date) {
    const caregiver = await storage.createUser({ email: `retry-${attemptCount}@example.com`, passwordHash: "x", name: "Care", role: "caregiver" });
    const child = await storage.createChildProfile({ userId: caregiver.id, name: "Kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    await storage.insertCrisisAlertDelivery({ crisisEventId: event.id, recipientId: caregiver.id, channel: "email", status: "failed", attemptCount, lastAttemptAt });
    const row = () => storage.crisisAlertDeliveriesList.find((d) => d.crisisEventId === event.id && d.channel === "email")!;
    return { caregiver, row };
  }

  it("two runners at once send one email, as attempt n + 1", async () => {
    const storage = new MemoryStorage();
    const { caregiver, row } = await failedDelivery(storage, 1, new Date(Date.now() - 60 * 60_000));
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });

    await Promise.all([retryFailedCrisisEmails(storage), retryFailedCrisisEmails(storage)]);

    await vi.waitFor(() => expect(row().status).toBe("delivered"));
    expect(send.mock.calls.filter(([args]) => args.to === caregiver.email)).toHaveLength(1);
    expect(row().attemptCount).toBe(2);
  });

  it("an attempt claimed by a runner that then died is retried after the backoff, not before", async () => {
    const storage = new MemoryStorage();
    const { row } = await failedDelivery(storage, 1, new Date(Date.now() - 60 * 60_000));
    // A runner claimed attempt 2 just now and stopped before sending: the row is still failed, at attempt 2.
    expect(await storage.claimCrisisEmailRetry(row().crisisEventId, row().recipientId, 1, new Date())).toBe(true);
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });

    await retryFailedCrisisEmails(storage);
    expect(send).not.toHaveBeenCalled();

    row().lastAttemptAt = new Date(Date.now() - 60 * 60_000);
    await retryFailedCrisisEmails(storage);
    await vi.waitFor(() => expect(row().status).toBe("delivered"));
    expect(send).toHaveBeenCalledTimes(1);
    expect(row().attemptCount).toBe(3);
  });

  it("a claim fails when the attempt count moved on or the row is no longer failed", async () => {
    const storage = new MemoryStorage();
    const { row } = await failedDelivery(storage, 1, new Date(0));
    const { crisisEventId, recipientId } = row();
    expect(await storage.claimCrisisEmailRetry(crisisEventId, recipientId, 2, new Date())).toBe(false);
    expect(await storage.claimCrisisEmailRetry(crisisEventId, recipientId, 1, new Date())).toBe(true);
    expect(await storage.claimCrisisEmailRetry(crisisEventId, recipientId, 1, new Date())).toBe(false);
    row().status = "delivered";
    expect(await storage.claimCrisisEmailRetry(crisisEventId, recipientId, 2, new Date())).toBe(false);
  });
});

// AUX-95 review fix (docs/backlog/AUX-95.md): the time was read before the provider call, so the provider's
// own time was missing from a delivered email's stored time and its fired-to-delivered latency.
describe("crisis email delivered latency", () => {
  const PROVIDER_MS = 5_000;
  const fired = new Date("2026-10-13T12:00:00.000Z");

  afterEach(() => vi.useRealTimers());

  async function setUp() {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({ email: "lat@example.com", passwordHash: "x", name: "C", role: "caregiver" });
    const child = await storage.createChildProfile({
      userId: caregiver.id,
      name: "Kid",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fired);
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    await storage.insertCrisisAlertDelivery({ crisisEventId: event.id, recipientId: caregiver.id, channel: "email", status: "pending", attemptCount: 0 });
    const ctx = { crisisEvent: event, storage, recipientId: caregiver.id, to: caregiver.email!, childName: child.name, payload: {} };
    const row = () =>
      storage.crisisAlertDeliveriesList.find(
        (d) => d.crisisEventId === event.id && d.recipientId === caregiver.id && d.channel === "email",
      );
    return { ctx, row };
  }

  it("counts the provider's time: delivered is when the provider answered", async () => {
    const { ctx, row } = await setUp();
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockImplementation(async () => {
      vi.setSystemTime(new Date(fired.getTime() + PROVIDER_MS));
      return { ok: true };
    });
    const recorded = vi.spyOn(metrics, "recordCrisisAlertDelivery");

    await sendEmailAttempt(ctx, 1);

    expect(recorded).toHaveBeenCalledWith(expect.objectContaining({ outcome: "delivered", latencyMs: PROVIDER_MS }));
    expect(row()?.status).toBe("delivered");
    expect(new Date(row()!.lastAttemptAt!).getTime()).toBe(fired.getTime() + PROVIDER_MS);
  });

  it("a failed attempt keeps the attempt's start time and records no latency", async () => {
    const { ctx, row } = await setUp();
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockImplementation(async () => {
      vi.setSystemTime(new Date(fired.getTime() + PROVIDER_MS));
      return { ok: false, failure: "provider_rejected" };
    });
    const recorded = vi.spyOn(metrics, "recordCrisisAlertDelivery");

    await sendEmailAttempt(ctx, 1);

    expect(recorded).toHaveBeenCalledWith({ channel: "email", outcome: "failed", attempt: 1 });
    expect(row()?.status).toBe("failed");
    expect(new Date(row()!.lastAttemptAt!).getTime()).toBe(fired.getTime());
  });
});
