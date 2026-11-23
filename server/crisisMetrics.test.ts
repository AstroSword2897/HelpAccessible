/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "./storage";
import * as crisisEmail from "./crisisEmail";

// Only the two AUX-95 recorders are replaced; everything else (withSpan, the existing crisis
// counters) stays real so the code under test runs unchanged.
const recordCrisisEvaluationDuration = vi.fn();
const recordCrisisAlertDelivery = vi.fn();
vi.mock("./observability/metrics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./observability/metrics")>()),
  recordCrisisEvaluationDuration: (...args: unknown[]) => recordCrisisEvaluationDuration(...args),
  recordCrisisAlertDelivery: (...args: unknown[]) => recordCrisisAlertDelivery(...args),
}));

const { evaluateCrisisTriggers } = await import("./crisisEngine");
const { EMAIL_RETRY_ATTEMPTS, sendEmailAttempt } = await import("./crisisAlerts");

async function makeChild(storage: MemoryStorage) {
  const caregiver = await storage.createUser({
    email: `crisis-metrics-${Date.now()}-${Math.random()}@example.com`,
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
  return { caregiver, child };
}

describe("crisis evaluation duration (AUX-95)", () => {
  beforeEach(() => recordCrisisEvaluationDuration.mockClear());

  it("records the duration with outcome none when nothing fires", async () => {
    const storage = new MemoryStorage();
    const { child } = await makeChild(storage);
    await evaluateCrisisTriggers({ childId: child.id }, storage);
    expect(recordCrisisEvaluationDuration).toHaveBeenCalledTimes(1);
    const [durationMs, outcome] = recordCrisisEvaluationDuration.mock.calls[0];
    expect(outcome).toBe("none");
    expect(durationMs).toBeGreaterThanOrEqual(0);
  });

  it("records outcome fired when a trigger fires", async () => {
    const storage = new MemoryStorage();
    const { child } = await makeChild(storage);
    const now = new Date("2026-07-08T12:00:00.000Z");
    // Same setup as phase4.test "recommendation_neglect aging": a recommendation persisting across
    // two snapshots 8 days apart with no completion since fires recommendation_neglect.
    for (const at of ["2026-06-28T12:00:00.000Z", "2026-07-06T12:00:00.000Z"]) {
      await storage.insertOutcomeSnapshot(child.id, {
        windowDays: 28,
        patternIds: [],
        severityCounts: { low: 0, medium: 0, high: 0 },
        abcEventCount: 0,
        recommendationIds: ["visual_schedule"],
        // ADR-019 / Package 2: neglect reads adopted ideas, so the fixture's idea is in the plan.
        recommendationLineage: { displayed: ["visual_schedule"], selected: ["visual_schedule"], gateAllowed: ["visual_schedule"], gateRefused: [], applied: ["visual_schedule"], inPlan: ["visual_schedule"] },
        adherence7d: null,
      });
      const rows = (storage as unknown as { outcomeSnapshotsList: Array<{ snapshotAt: Date; createdAt: Date }> })
        .outcomeSnapshotsList;
      rows[rows.length - 1].snapshotAt = new Date(at);
      rows[rows.length - 1].createdAt = new Date(at);
    }

    // ADR-019 / package 2: neglect also requires the idea in the care plan now.
    await storage.replaceCarePlanItems(
      child.id,
      [{ childId: child.id, goalText: "Goal", reviewDate: now, status: "active", source: "rule_engine", interventionId: "visual_schedule" }] as never,
    );
    const result = await evaluateCrisisTriggers({ childId: child.id, now }, storage);
    expect(result.triggered.length).toBeGreaterThan(0);
    expect(recordCrisisEvaluationDuration).toHaveBeenCalledWith(expect.any(Number), "fired");
  });

  it("records outcome error when evaluation throws, and still throws", async () => {
    const storage = new MemoryStorage();
    const { child } = await makeChild(storage);
    vi.spyOn(storage, "getCrisisSuppressionRules").mockRejectedValue(new Error("db down"));
    await expect(evaluateCrisisTriggers({ childId: child.id }, storage)).rejects.toThrow("db down");
    expect(recordCrisisEvaluationDuration).toHaveBeenCalledWith(expect.any(Number), "error");
  });
});

describe("crisis alert email delivery (AUX-95)", () => {
  beforeEach(() => recordCrisisAlertDelivery.mockClear());
  afterEach(() => vi.restoreAllMocks());

  async function setup() {
    const storage = new MemoryStorage();
    const { caregiver, child } = await makeChild(storage);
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
    const ctx = { crisisEvent: event, storage, recipientId: caregiver.id, to: caregiver.email!, childName: child.name, payload: {} };
    return { ctx, event };
  }

  it("a delivered email records outcome delivered and the fired-to-delivered latency", async () => {
    const { ctx, event } = await setup();
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const before = Date.now();
    await sendEmailAttempt(ctx, 1);
    expect(recordCrisisAlertDelivery).toHaveBeenCalledTimes(1);
    const [args] = recordCrisisAlertDelivery.mock.calls[0];
    expect(args).toMatchObject({ channel: "email", outcome: "delivered", attempt: 1 });
    const firedAt = new Date(event.firedAt).getTime();
    expect(args.latencyMs).toBeGreaterThanOrEqual(0);
    expect(args.latencyMs).toBeLessThanOrEqual(Date.now() - firedAt);
    expect(args.latencyMs).toBeGreaterThanOrEqual(before - firedAt);
  });

  it("a failed attempt with retries left records outcome failed, without latency", async () => {
    const { ctx } = await setup();
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: false });
    await sendEmailAttempt(ctx, 1);
    expect(recordCrisisAlertDelivery).toHaveBeenCalledWith({ channel: "email", outcome: "failed", attempt: 1 });
  });

  it("the final failed attempt records outcome failed_permanent", async () => {
    const { ctx } = await setup();
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: false });
    await sendEmailAttempt(ctx, EMAIL_RETRY_ATTEMPTS);
    expect(recordCrisisAlertDelivery).toHaveBeenCalledWith({
      channel: "email",
      outcome: "failed_permanent",
      attempt: EMAIL_RETRY_ATTEMPTS,
    });
  });
});
