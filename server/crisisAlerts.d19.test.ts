/** @vitest-environment node */
/**
 * D-19 rest (docs/backlog/D19-crisis-delivery-remainder.md):
 * - a reminder is a delivery with its own record, retries and alerting;
 * - one recipient's failure never stops the others, and a repair pass restores missing records;
 * - every crisis job run is counted, ok or error.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "./storage";
import {
  deliverCrisisAlert,
  EMAIL_RETRY_ATTEMPTS,
  remindUnacknowledgedCrisisAlerts,
  repairMissingCrisisDeliveries,
  retryFailedCrisisEmails,
} from "./crisisAlerts";
import { runCrisisJob } from "./crisisJobs";
import * as crisisEmail from "./crisisEmail";
import * as metrics from "./observability/metrics";

afterEach(() => vi.restoreAllMocks());

type Row = {
  crisisEventId: number;
  recipientId: number;
  channel: string;
  status: string;
  attemptCount: number;
  lastAttemptAt: Date | null;
};
const rows = (s: MemoryStorage) => (s as unknown as { crisisAlertDeliveriesList: Row[] }).crisisAlertDeliveriesList;
const rowsFor = (s: MemoryStorage, eventId: number) => rows(s).filter((r) => r.crisisEventId === eventId);
const links = (s: MemoryStorage) =>
  (s as unknown as { therapistChildLinksList: { therapistId: number; status: string }[] }).therapistChildLinksList;

async function family(storage: MemoryStorage, email = "parent@example.com") {
  const caregiver = await storage.createUser({ email, passwordHash: "x", name: "Care", role: "caregiver" });
  const child = await storage.createChildProfile({
    userId: caregiver.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { caregiver, child };
}

async function withTherapist(storage: MemoryStorage) {
  const { caregiver, child } = await family(storage);
  const therapist = await storage.createUser({ email: "t@example.com", passwordHash: "x", name: "T", role: "therapist" });
  await storage.createTherapistChildLink({
    therapistId: therapist.id,
    childId: child.id,
    caregiverId: caregiver.id,
    inviteId: 1,
    expiresAt: new Date(Date.now() + 86_400_000),
  });
  return { caregiver, child, therapist };
}

const minutesAfter = (firedAt: Date | string | null, minutes: number) =>
  new Date(new Date(firedAt as Date).getTime() + minutes * 60_000);

describe("a reminder is a delivery with its own record (D-19)", () => {
  it("each recipient gets an email_reminder row, sent as a reminder and recorded as delivered", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child, therapist } = await withTherapist(storage);
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });

    expect(await remindUnacknowledgedCrisisAlerts(storage, minutesAfter(event.firedAt, 16))).toBe(1);

    await vi.waitFor(() =>
      expect(rowsFor(storage, event.id).filter((r) => r.channel === "email_reminder" && r.status === "delivered")).toHaveLength(2),
    );
    const reminderRecipients = rowsFor(storage, event.id).filter((r) => r.channel === "email_reminder").map((r) => r.recipientId);
    expect(new Set(reminderRecipients)).toEqual(new Set([caregiver.id, therapist.id]));
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.every(([args]) => args.reminder === true)).toBe(true);
  });

  it("a failed reminder is recorded, counted, and retried as a reminder until it is delivered", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await family(storage);
    const counted = vi.spyOn(metrics, "recordCrisisAlertDelivery");
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValueOnce({ ok: false, failure: "provider down" });
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });

    await remindUnacknowledgedCrisisAlerts(storage, minutesAfter(event.firedAt, 16));
    const reminder = () => rowsFor(storage, event.id).find((r) => r.channel === "email_reminder")!;
    await vi.waitFor(() => expect(reminder().status).toBe("failed"));
    expect(counted).toHaveBeenCalledWith(expect.objectContaining({ channel: "email_reminder", outcome: "failed" }));

    send.mockResolvedValue({ ok: true });
    reminder().lastAttemptAt = new Date(Date.now() - 60 * 60_000);
    await retryFailedCrisisEmails(storage);

    await vi.waitFor(() => expect(reminder().status).toBe("delivered"));
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ reminder: true, to: caregiver.email }));
    expect(reminder().attemptCount).toBe(2);
  });

  it("a reminder that fails every attempt becomes failed_permanent, which the delivery alert watches", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await family(storage);
    const counted = vi.spyOn(metrics, "recordCrisisAlertDelivery");
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: false, failure: "provider down" });
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    await storage.insertCrisisAlertDelivery({
      crisisEventId: event.id,
      recipientId: caregiver.id,
      channel: "email_reminder",
      status: "failed",
      attemptCount: EMAIL_RETRY_ATTEMPTS - 1,
      lastAttemptAt: new Date(0),
    });

    await retryFailedCrisisEmails(storage);

    const reminder = () => rowsFor(storage, event.id).find((r) => r.channel === "email_reminder")!;
    await vi.waitFor(() => expect(reminder().status).toBe("failed_permanent"));
    expect(counted).toHaveBeenCalledWith(expect.objectContaining({ channel: "email_reminder", outcome: "failed_permanent" }));
  });

  it("a synthetic household gets no reminder row and no email", async () => {
    const storage = new MemoryStorage();
    const { child } = await family(storage, "run1@synthetic.auxel.test");
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });

    await remindUnacknowledgedCrisisAlerts(storage, minutesAfter(event.firedAt, 16));

    expect(rowsFor(storage, event.id).filter((r) => r.channel === "email_reminder")).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it("a reminder retry to a therapist whose link was revoked is not sent, and is closed (D-9)", async () => {
    const storage = new MemoryStorage();
    const { child, therapist } = await withTherapist(storage);
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    await storage.insertCrisisAlertDelivery({
      crisisEventId: event.id,
      recipientId: therapist.id,
      channel: "email_reminder",
      status: "failed",
      attemptCount: 1,
      lastAttemptAt: new Date(0),
    });
    links(storage).find((l) => l.therapistId === therapist.id)!.status = "revoked";
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });

    await retryFailedCrisisEmails(storage);

    expect(send).not.toHaveBeenCalled();
    expect(rowsFor(storage, event.id).find((r) => r.channel === "email_reminder")!.status).toBe("failed_permanent");
  });

  it("the first alert email's record is untouched by a reminder (the banner reads only that one)", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await family(storage);
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValueOnce({ ok: true }).mockResolvedValue({ ok: false, failure: "x" });
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    await deliverCrisisAlert(event, storage);
    await vi.waitFor(() => expect(rowsFor(storage, event.id).find((r) => r.channel === "email")?.status).toBe("delivered"));

    await remindUnacknowledgedCrisisAlerts(storage, minutesAfter(event.firedAt, 16));
    await vi.waitFor(() => expect(rowsFor(storage, event.id).find((r) => r.channel === "email_reminder")?.status).toBe("failed"));

    const seen = await storage.listCrisisAlertDeliveriesForRecipient(event.id, caregiver.id);
    expect(seen.find((r) => r.channel === "email")?.status).toBe("delivered");
  });
});

describe("one recipient's failure never stops the others (D-19)", () => {
  it("when the first recipient's record can't be written, the next recipient still gets rows and an email", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child, therapist } = await withTherapist(storage);
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const rowFailed = vi.spyOn(metrics, "recordCrisisDeliveryRowFailed");
    const realInsert = storage.insertCrisisAlertDeliveryIfMissing.bind(storage);
    vi.spyOn(storage, "insertCrisisAlertDeliveryIfMissing").mockImplementation(async (row) => {
      if (row.recipientId === caregiver.id) throw new Error("connection reset");
      return realInsert(row);
    });
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });

    await expect(deliverCrisisAlert(event, storage)).resolves.toBeUndefined();

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0][0].to).toBe(therapist.email);
    expect(rowsFor(storage, event.id).filter((r) => r.recipientId === therapist.id).map((r) => r.channel).sort()).toEqual(["email", "in_app"]);
    expect(rowFailed).toHaveBeenCalled();
  });
});

describe("the repair pass restores missing delivery records (D-19)", () => {
  it("creates the missing in-app and email rows and sends the email once; a second pass sends nothing", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await family(storage);
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });

    expect(await repairMissingCrisisDeliveries(storage, minutesAfter(event.firedAt, 5))).toBe(2);
    await vi.waitFor(() => expect(rowsFor(storage, event.id).find((r) => r.channel === "email")?.status).toBe("delivered"));
    expect(rowsFor(storage, event.id).find((r) => r.channel === "in_app")?.status).toBe("pending");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toEqual(expect.objectContaining({ to: caregiver.email }));
    expect(send.mock.calls[0][0].reminder).not.toBe(true);

    expect(await repairMissingCrisisDeliveries(storage, minutesAfter(event.firedAt, 10))).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("two repair passes at once create one row per channel and send one email", async () => {
    const storage = new MemoryStorage();
    const { child } = await family(storage);
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });

    const now = minutesAfter(event.firedAt, 5);
    await Promise.all([repairMissingCrisisDeliveries(storage, now), repairMissingCrisisDeliveries(storage, now)]);

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(rowsFor(storage, event.id).filter((r) => r.channel === "email")).toHaveLength(1);
    expect(rowsFor(storage, event.id).filter((r) => r.channel === "in_app")).toHaveLength(1);
  });

  it("a repair that runs while the first delivery is still going sends no second email", async () => {
    const storage = new MemoryStorage();
    const { child } = await family(storage);
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });

    await Promise.all([deliverCrisisAlert(event, storage), repairMissingCrisisDeliveries(storage, minutesAfter(event.firedAt, 1))]);

    await vi.waitFor(() => expect(rowsFor(storage, event.id).find((r) => r.channel === "email")?.status).toBe("delivered"));
    expect(send).toHaveBeenCalledTimes(1);
    expect(rowsFor(storage, event.id)).toHaveLength(2);
  });

  it("a repair that can't write one record still repairs the other alerts, and counts the failure", async () => {
    const storage = new MemoryStorage();
    const first = await family(storage, "first@example.com");
    const second = await family(storage, "second@example.com");
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const rowFailed = vi.spyOn(metrics, "recordCrisisDeliveryRowFailed");
    const a = await storage.insertCrisisEvent({ childId: first.child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    const b = await storage.insertCrisisEvent({ childId: second.child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    const realInsert = storage.insertCrisisAlertDeliveryIfMissing.bind(storage);
    vi.spyOn(storage, "insertCrisisAlertDeliveryIfMissing").mockImplementation(async (row) => {
      if (row.crisisEventId === a.id) throw new Error("connection reset");
      return realInsert(row);
    });

    await expect(repairMissingCrisisDeliveries(storage, minutesAfter(b.firedAt, 5))).resolves.toBe(2);

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0][0].to).toBe("second@example.com");
    expect(rowFailed).toHaveBeenCalled();
  });

  it("leaves acknowledged alerts, alerts older than 24 hours, synthetic households and ended links alone", async () => {
    const storage = new MemoryStorage();
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });

    const a = await family(storage, "ack@example.com");
    const acknowledged = await storage.insertCrisisEvent({ childId: a.child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    await storage.updateCrisisEventStatus(acknowledged.id, { status: "acknowledged", acknowledgedAt: new Date(), acknowledgedBy: a.caregiver.id });

    const o = await family(storage, "old@example.com");
    const old = await storage.insertCrisisEvent({ childId: o.child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });

    const s = await family(storage, "run2@synthetic.auxel.test");
    const synthetic = await storage.insertCrisisEvent({ childId: s.child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });

    const t = await withTherapist(storage);
    const withEndedLink = await storage.insertCrisisEvent({ childId: t.child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    links(storage).find((l) => l.therapistId === t.therapist.id)!.status = "revoked";

    // "now" is 25 hours after `old` fired; every other alert fired a minute before "now".
    const now = minutesAfter(old.firedAt, 25 * 60);
    for (const e of storage.crisisEventsList) if (e.id !== old.id) e.firedAt = new Date(now.getTime() - 60_000);

    await repairMissingCrisisDeliveries(storage, now);

    expect(rowsFor(storage, acknowledged.id)).toEqual([]);
    expect(rowsFor(storage, old.id)).toEqual([]);
    expect(rowsFor(storage, synthetic.id).map((r) => r.channel)).toEqual(["in_app"]);
    expect(rowsFor(storage, withEndedLink.id).some((r) => r.recipientId === t.therapist.id)).toBe(false);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0][0].to).toBe(t.caregiver.email);
  });

  it("insertCrisisAlertDeliveryIfMissing says whether it created the row", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await family(storage);
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    const row = { crisisEventId: event.id, recipientId: caregiver.id, channel: "email" as const, status: "pending" as const, attemptCount: 0 };
    expect(await storage.insertCrisisAlertDeliveryIfMissing(row)).toBe(true);
    expect(await storage.insertCrisisAlertDeliveryIfMissing(row)).toBe(false);
    expect(rowsFor(storage, event.id)).toHaveLength(1);
  });
});

describe("every crisis job run is counted (D-19)", () => {
  it("records ok for a run that finishes", async () => {
    const counted = vi.spyOn(metrics, "recordCrisisJobRun");
    await runCrisisJob("email_retry", async () => undefined);
    expect(counted).toHaveBeenCalledWith({ job: "email_retry", outcome: "ok" });
  });

  it("records error for a run that throws, and never rejects (a crisis job must not take the server down)", async () => {
    const counted = vi.spyOn(metrics, "recordCrisisJobRun");
    await expect(runCrisisJob("reminder", async () => { throw new Error("db down"); })).resolves.toBeUndefined();
    expect(counted).toHaveBeenCalledWith({ job: "reminder", outcome: "error" });
  });
});
