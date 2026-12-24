/** @vitest-environment node */
/**
 * D-19 rest on Postgres (docs/backlog/D19-crisis-delivery-remainder.md): one record per recipient and channel even
 * when two repair passes race, reminders stored as `email_reminder` rows (migration 094 widens the channel check),
 * and a reminder retry claimed on its own channel. Only the email provider is stubbed.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { crisisAlertDeliveries } from "@shared/schema";
import { db } from "../../server/db";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

const sendCrisisAlertEmail = vi.fn();
vi.mock("../../server/crisisEmail", () => ({
  sendCrisisAlertEmail: (...args: unknown[]) => sendCrisisAlertEmail(...args),
}));

const { repairMissingCrisisDeliveries, remindUnacknowledgedCrisisAlerts, retryFailedCrisisEmails } = await import("../../server/crisisAlerts");

async function familyWithAlert() {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const caregiver = await storage.createUser({ email: `d19-${stamp}@example.com`, passwordHash: "h", name: "Care", role: "caregiver" });
  const child = await storage.createChildProfile({
    userId: caregiver.id,
    name: `d19-${stamp}`,
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
  return { caregiver, child, event };
}

const rowsOf = (eventId: number) => db!.select().from(crisisAlertDeliveries).where(eq(crisisAlertDeliveries.crisisEventId, eventId));
const after = (firedAt: Date | string, minutes: number) => new Date(new Date(firedAt).getTime() + minutes * 60_000);
// The database is shared with other system tests, whose open alerts the repair and reminder passes also cover:
// assert on this test's own alert and recipient only.
const sentTo = (email: string) => sendCrisisAlertEmail.mock.calls.filter(([args]) => (args as { to: string }).to === email);

describeSystem("D-19 crisis delivery records (Postgres)", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => resetStorageForTests());
  beforeEach(() => sendCrisisAlertEmail.mockReset());

  it("insertCrisisAlertDeliveryIfMissing creates once and then reports the row exists", async () => {
    const { caregiver, event } = await familyWithAlert();
    const row = { crisisEventId: event.id, recipientId: caregiver.id, channel: "email" as const, status: "pending" as const, attemptCount: 0 };
    expect(await storage.insertCrisisAlertDeliveryIfMissing(row)).toBe(true);
    expect(await storage.insertCrisisAlertDeliveryIfMissing(row)).toBe(false);
    expect(await rowsOf(event.id)).toHaveLength(1);
  });

  it("two repair passes at once create one row per channel and send one email", async () => {
    sendCrisisAlertEmail.mockResolvedValue({ ok: true });
    const { caregiver, event } = await familyWithAlert();
    const now = after(event.firedAt, 5);

    await Promise.all([repairMissingCrisisDeliveries(storage, now), repairMissingCrisisDeliveries(storage, now)]);

    await vi.waitFor(async () => expect((await rowsOf(event.id)).find((r) => r.channel === "email")?.status).toBe("delivered"));
    const rows = await rowsOf(event.id);
    expect(rows.map((r) => r.channel).sort()).toEqual(["email", "in_app"]);
    expect(sentTo(caregiver.email)).toHaveLength(1);
  });

  it("a reminder is stored as an email_reminder row, and its failed attempt is retried on its own channel", async () => {
    const { caregiver, event } = await familyWithAlert();
    sendCrisisAlertEmail.mockImplementation(async (args: { to: string }) =>
      args.to === caregiver.email ? { ok: false, failure: "provider down" } : { ok: true },
    );

    expect(await remindUnacknowledgedCrisisAlerts(storage, after(event.firedAt, 16))).toBeGreaterThanOrEqual(1);
    const reminder = async () => (await rowsOf(event.id)).find((r) => r.channel === "email_reminder");
    await vi.waitFor(async () => expect((await reminder())?.status).toBe("failed"));

    await db!.update(crisisAlertDeliveries).set({ lastAttemptAt: new Date(0) }).where(eq(crisisAlertDeliveries.crisisEventId, event.id));
    sendCrisisAlertEmail.mockResolvedValue({ ok: true });
    await retryFailedCrisisEmails(storage);

    await vi.waitFor(async () => expect((await reminder())?.status).toBe("delivered"));
    expect((await reminder())?.attemptCount).toBe(2);
    const mine = sentTo(caregiver.email);
    expect(mine).toHaveLength(2);
    expect(mine.every(([args]) => (args as { reminder?: boolean }).reminder === true)).toBe(true);
    // The banner's own row is untouched: the reminder never wrote to the `email` channel.
    expect((await rowsOf(event.id)).some((r) => r.channel === "email")).toBe(false);
  });
});
