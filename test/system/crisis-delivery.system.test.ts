/** @vitest-environment node */
/**
 * AUX-95: crisis alert delivery and evaluation on Postgres (DatabaseStorage), with the crisis
 * path itself unmocked. Only the email provider is stubbed (no real mail is sent) and the two
 * AUX-95 metric recorders are observed.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { crisisAlertDeliveries } from "@shared/schema";
import { db } from "../../server/db";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

const sendCrisisAlertEmail = vi.fn();
vi.mock("../../server/crisisEmail", () => ({
  sendCrisisAlertEmail: (...args: unknown[]) => sendCrisisAlertEmail(...args),
}));

const recordCrisisEvaluationDuration = vi.fn();
const recordCrisisAlertDelivery = vi.fn();
vi.mock("../../server/observability/metrics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../server/observability/metrics")>()),
  recordCrisisEvaluationDuration: (...args: unknown[]) => recordCrisisEvaluationDuration(...args),
  recordCrisisAlertDelivery: (...args: unknown[]) => recordCrisisAlertDelivery(...args),
}));

const { deliverCrisisAlert, sendEmailAttempt, EMAIL_RETRY_ATTEMPTS, retryFailedCrisisEmails } = await import("../../server/crisisAlerts");
const { evaluateCrisisTriggers } = await import("../../server/crisisEngine");

async function makeCaregiverAndChild() {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const caregiver = await storage.createUser({
    email: `crisis-${stamp}@example.com`,
    passwordHash: "h",
    name: "Care",
    role: "caregiver",
  });
  const child = await storage.createChildProfile({
    userId: caregiver.id,
    name: `crisis-${stamp}`,
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { caregiver, child };
}

describeSystem("crisis alert delivery and evaluation (Postgres)", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => resetStorageForTests());
  beforeEach(() => {
    sendCrisisAlertEmail.mockReset();
    recordCrisisEvaluationDuration.mockClear();
    recordCrisisAlertDelivery.mockClear();
  });

  it("a fired crisis creates in-app and email deliveries; the email is marked delivered and measured", async () => {
    sendCrisisAlertEmail.mockResolvedValue({ ok: true });
    const { caregiver, child } = await makeCaregiverAndChild();
    const event = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "critical",
      triggerPayload: {},
    });

    await deliverCrisisAlert(event, storage);
    // deliverCrisisAlert starts the first email attempt without awaiting it.
    await vi.waitFor(async () => {
      const rows = await storage.listCrisisAlertDeliveriesForRecipient(event.id, caregiver.id);
      expect(rows.find((r) => r.channel === "email")?.status).toBe("delivered");
    });

    const rows = await storage.listCrisisAlertDeliveriesForRecipient(event.id, caregiver.id);
    expect(rows.find((r) => r.channel === "in_app")?.status).toBe("pending");
    // The storage listing exposes channel and status only; read attempt and delivery time directly.
    const [email] = await db!
      .select()
      .from(crisisAlertDeliveries)
      .where(
        and(
          eq(crisisAlertDeliveries.crisisEventId, event.id),
          eq(crisisAlertDeliveries.recipientId, caregiver.id),
          eq(crisisAlertDeliveries.channel, "email"),
        ),
      );
    expect(email.attemptCount).toBe(1);
    expect(email.deliveredAt).toBeInstanceOf(Date);
    expect(recordCrisisAlertDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "email", outcome: "delivered", attempt: 1, latencyMs: expect.any(Number) }),
    );
    const { latencyMs } = recordCrisisAlertDelivery.mock.calls[0][0] as { latencyMs: number };
    expect(latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("the last failed attempt is stored as failed_permanent, recorded, and never retried", async () => {
    sendCrisisAlertEmail.mockResolvedValue({ ok: false });
    const { caregiver, child } = await makeCaregiverAndChild();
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

    await sendEmailAttempt(
      { crisisEvent: event, storage, recipientId: caregiver.id, to: caregiver.email!, childName: child.name, payload: {} },
      EMAIL_RETRY_ATTEMPTS,
    );

    const email = (await storage.listCrisisAlertDeliveriesForRecipient(event.id, caregiver.id)).find(
      (r) => r.channel === "email",
    );
    expect(email?.status).toBe("failed_permanent");
    expect(recordCrisisAlertDelivery).toHaveBeenCalledWith({
      channel: "email",
      outcome: "failed_permanent",
      attempt: EMAIL_RETRY_ATTEMPTS,
    });
    const retryQueue = await storage.listFailedCrisisEmailDeliveries();
    expect(retryQueue.some((r) => r.crisisEventId === event.id)).toBe(false);
  });

  // READY-1 §2: the audit reproduced two sends from two runners at once; the claim makes it one.
  it("two instances retrying the same failed email at once send it once", async () => {
    sendCrisisAlertEmail.mockImplementation(() => new Promise((r) => setTimeout(() => r({ ok: true }), 150)));
    const { caregiver, child } = await makeCaregiverAndChild();
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    await storage.insertCrisisAlertDelivery({
      crisisEventId: event.id,
      recipientId: caregiver.id,
      channel: "email",
      status: "failed",
      attemptCount: 1,
      lastAttemptAt: new Date(Date.now() - 60 * 60_000),
    });

    await Promise.all([retryFailedCrisisEmails(storage), retryFailedCrisisEmails(storage)]);

    await vi.waitFor(async () => {
      const rows = await storage.listCrisisAlertDeliveriesForRecipient(event.id, caregiver.id);
      expect(rows.find((r) => r.channel === "email")?.status).toBe("delivered");
    });
    expect(sendCrisisAlertEmail.mock.calls.filter(([args]) => (args as { to: string }).to === caregiver.email)).toHaveLength(1);
    const [email] = await db!
      .select()
      .from(crisisAlertDeliveries)
      .where(and(eq(crisisAlertDeliveries.crisisEventId, event.id), eq(crisisAlertDeliveries.channel, "email")));
    expect(email.attemptCount).toBe(2);
  });

  it("evaluating a child with no signals on Postgres records outcome none", async () => {
    const { child } = await makeCaregiverAndChild();
    const result = await evaluateCrisisTriggers({ childId: child.id }, storage);
    expect(result.triggered).toEqual([]);
    expect(recordCrisisEvaluationDuration).toHaveBeenCalledWith(expect.any(Number), "none");
  });
});

// D-9 (1.7a audit F-A): on Postgres too, an expired therapist link is not access for crisis alerts.
describeSystem("crisis recipients exclude expired therapist links (Postgres)", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => resetStorageForTests());

  it("getLinkedTherapistsForChild returns the current therapist and not the expired one", async () => {
    const { caregiver, child } = await makeCaregiverAndChild();
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const therapist = async (label: string, expiresAt: Date) => {
      const user = await storage.createUser({ email: `${label}-${stamp}@example.com`, passwordHash: "h", name: label, role: "therapist" });
      const invite = await storage.createTherapistInvite({
        tokenHash: `${label}-${stamp}`.padEnd(64, "0"),
        caregiverId: caregiver.id,
        childId: child.id,
        inviteeEmail: user.email,
        expiresAt: new Date(Date.now() + 86_400_000),
      });
      await storage.createTherapistChildLink({ therapistId: user.id, childId: child.id, caregiverId: caregiver.id, inviteId: invite.id, expiresAt });
      return user;
    };
    const current = await therapist("current", new Date(Date.now() + 86_400_000));
    const expired = await therapist("expired", new Date(Date.now() - 86_400_000));

    const ids = (await storage.getLinkedTherapistsForChild(child.id)).map((u) => u.id);
    expect(ids).toContain(current.id);
    expect(ids).not.toContain(expired.id);
  });
});
