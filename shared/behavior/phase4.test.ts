import { describe, expect, it } from "vitest";
import type { BehaviorEvent } from "../schema";
import { MemoryStorage, resetStorageForTests } from "../../server/storage";
import { generateInviteToken, verifyInviteToken } from "../../server/therapistAuth";
import { evaluateCrisisTriggers, persistNewCrisisTriggers, runCrisisEvaluationForChild } from "../../server/crisisEngine";
import { deliverCrisisAlert } from "../../server/crisisAlerts";

function abc(
  childId: number,
  partial: Partial<BehaviorEvent> & Pick<BehaviorEvent, "occurredAt">,
): Parameters<MemoryStorage["createBehaviorEvent"]>[0] {
  return {
    childId,
    antecedent: partial.antecedent ?? "math",
    behavior: partial.behavior ?? "leave",
    consequence: partial.consequence ?? "quiet space offered",
    severity: partial.severity ?? "high",
    contextTags: partial.contextTags ?? [],
    notes: partial.notes ?? null,
    occurredAt: partial.occurredAt,
  };
}

function priorPeriodAbc(childId: number, daysBack: number, severity: BehaviorEvent["severity"] = "medium") {
  return abc(childId, {
    occurredAt: daysAgo(daysBack),
    severity,
    antecedent: "noise in hallway",
    behavior: "covering ears",
  });
}

function daysAgo(n: number): Date {
  const d = new Date();
  d.setUTCHours(10, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - n);
  return d;
}

async function insertOutcomeSnapshotAt(
  storage: MemoryStorage,
  childId: number,
  snapshotAt: Date,
  recommendationIds: string[],
) {
  await storage.insertOutcomeSnapshot(childId, {
    windowDays: 28,
    patternIds: [],
    severityCounts: { low: 0, medium: 0, high: 0 },
    abcEventCount: 0,
    recommendationIds,
    // ADR-019 / Package 2: neglect reads ideas the caregiver adopted; these fixtures model adopted ideas.
    recommendationLineage: { displayed: recommendationIds, selected: recommendationIds, gateAllowed: recommendationIds, gateRefused: [], applied: recommendationIds, inPlan: recommendationIds },
    adherence7d: null,
  });
  const rows = (storage as any).outcomeSnapshotsList as Array<{ snapshotAt: Date; createdAt: Date }>;
  rows[rows.length - 1].snapshotAt = snapshotAt;
  rows[rows.length - 1].createdAt = snapshotAt;
}

async function seedEscalatingAbcPattern(storage: MemoryStorage, childId: number) {
  const events = [
    abc(childId, { occurredAt: daysAgo(3), severity: "high" }),
    abc(childId, { occurredAt: daysAgo(4), severity: "high" }),
    abc(childId, { occurredAt: daysAgo(5), severity: "high" }),
    abc(childId, { occurredAt: daysAgo(12), severity: "high" }),
    abc(childId, { occurredAt: daysAgo(14), severity: "medium" }),
    priorPeriodAbc(childId, 35),
    priorPeriodAbc(childId, 36),
    priorPeriodAbc(childId, 37),
    priorPeriodAbc(childId, 38, "high"),
  ];
  for (const event of events) {
    await storage.createBehaviorEvent(event);
  }
}

describe("therapistAuth", () => {
  it("generateInviteToken produces 48 hex chars", () => {
    const { token, tokenHash } = generateInviteToken();
    expect(token).toHaveLength(48);
    expect(tokenHash).toHaveLength(64);
    expect(verifyInviteToken(token, tokenHash)).toBe(true);
    expect(verifyInviteToken(token + "x", tokenHash)).toBe(false);
  });
});

describe("therapist invite + isolation", () => {
  beforeEach(() => resetStorageForTests());

  it("creates therapist link scoped to one child", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c@example.com",
      passwordHash: "x",
      name: "Caregiver",
      role: "caregiver",
    } as any);
    const child1 = await storage.createChildProfile({
      userId: caregiver.id,
      name: "A",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    const child2 = await storage.createChildProfile({
      userId: caregiver.id,
      name: "B",
      avatar: "b.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    const therapist = await storage.createUser({
      email: "t@example.com",
      passwordHash: "x",
      name: "Therapist",
      role: "therapist",
    } as any);
    const { token, tokenHash } = generateInviteToken();
    const invite = await storage.createTherapistInvite({
      tokenHash,
      caregiverId: caregiver.id,
      childId: child1.id,
      inviteeEmail: therapist.email,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    await storage.createTherapistChildLink({
      therapistId: therapist.id,
      childId: child1.id,
      caregiverId: caregiver.id,
      inviteId: invite.id,
    });

    const link1 = await storage.getTherapistChildLink(therapist.id, child1.id);
    const link2 = await storage.getTherapistChildLink(therapist.id, child2.id);
    expect(link1?.status).toBe("active");
    expect(link2).toBeUndefined();
  });
});

describe("evaluateCrisisTriggers", () => {
  beforeEach(() => resetStorageForTests());

  it("does not fire pattern_threshold without persistence snapshots", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c2@example.com",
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

    const result = await evaluateCrisisTriggers({ childId: child.id }, storage);
    expect(result.triggered.some((t) => t.triggerType === "pattern_threshold")).toBe(false);
  });

  it("deduplicates open crisis events", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c3@example.com",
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

    await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "urgent",
      triggerPayload: {},
    });

    const fired = await persistNewCrisisTriggers(
      child.id,
      {
        triggered: [
          {
            triggerType: "caregiver_sos",
            severity: "urgent",
            triggerPayload: {},
          },
        ],
        suppressed: [],
        evaluated: [],
      },
      storage,
    );
    expect(fired).toBe(0);
  });

  it("deduplicates caregiver_sos when existing event is escalated", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c3b@example.com",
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
    await storage.updateCrisisEventStatus(event.id, {
      status: "escalated",
      escalatedAt: new Date(),
      escalatedBy: caregiver.id,
    });

    const fired = await persistNewCrisisTriggers(
      child.id,
      {
        triggered: [
          {
            triggerType: "caregiver_sos",
            severity: "urgent",
            triggerPayload: {},
          },
        ],
        suppressed: [],
        evaluated: [],
      },
      storage,
    );
    expect(fired).toBe(0);
    expect(await storage.getOpenCrisisEvent(child.id, "caregiver_sos")).toBeDefined();
  });

  it("allows new caregiver_sos after resolved", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c3c@example.com",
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
    await storage.updateCrisisEventStatus(event.id, {
      status: "resolved",
      resolvedAt: new Date(),
      resolvedBy: caregiver.id,
    });

    expect(await storage.getOpenCrisisEvent(child.id, "caregiver_sos")).toBeUndefined();

    const fired = await persistNewCrisisTriggers(
      child.id,
      {
        triggered: [
          {
            triggerType: "caregiver_sos",
            severity: "urgent",
            triggerPayload: {},
          },
        ],
        suppressed: [],
        evaluated: [],
      },
      storage,
    );
    expect(fired).toBe(1);
  });

  it("records analysis snapshots on each evaluation run", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c4@example.com",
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

    await runCrisisEvaluationForChild(storage, child.id, "abc_ingest");
    await runCrisisEvaluationForChild(storage, child.id, "abc_ingest");

    const snapshots = await storage.listCrisisSignalSnapshots(child.id, 10);
    expect(snapshots.length).toBe(2);
    expect(snapshots.every((s) => s.source === "abc_ingest")).toBe(true);
  });

  it("does not fire pattern_threshold with only one analysis snapshot", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c5@example.com",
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

    await storage.insertCrisisSignalSnapshot({
      childId: child.id,
      source: "abc_ingest",
      windowDays: 28,
      patternIds: ["SEVERITY_RISING"],
      actionPatternIds: ["SEVERITY_RISING"],
      recommendationIds: [],
      abcEventCount: 3,
      tabletSummary: {},
    });

    const result = await evaluateCrisisTriggers({ childId: child.id }, storage);
    expect(result.triggered.some((t) => t.triggerType === "pattern_threshold")).toBe(false);
  });

  it("fires pattern_threshold after two evals with persistent action pattern", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c7@example.com",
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

    await seedEscalatingAbcPattern(storage, child.id);

    const firstFired = await runCrisisEvaluationForChild(storage, child.id, "abc_ingest");
    expect(firstFired).toBe(0);

    const secondFired = await runCrisisEvaluationForChild(storage, child.id, "abc_ingest");
    expect(secondFired).toBe(1);

    const open = await storage.getOpenCrisisEvent(child.id, "pattern_threshold");
    expect(open).toBeDefined();
    expect(open?.triggerType).toBe("pattern_threshold");

    const payload = (open?.triggerPayload ?? {}) as Record<string, unknown>;
    const patternIds = payload.patternIds as string[];
    expect(patternIds.length).toBeGreaterThan(0);
    expect(Array.isArray(payload.signalSnapshotIds)).toBe(true);
    expect((payload.signalSnapshotIds as number[]).length).toBe(2);
  });
});

describe("recommendation_neglect aging", () => {
  it("ages neglect from first persistent snapshot and ignores completions before recommendation", async () => {
    const storage = new MemoryStorage();
    const now = new Date("2026-07-08T12:00:00.000Z");
    const caregiver = await storage.createUser({
      email: "c8@example.com",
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

    // Completion before the recommendation was first seen — should not clear neglect
    await storage.recordInterventionCompletion(child.id, {
      interventionId: "visual_schedule",
      completedAt: new Date("2026-06-20T12:00:00.000Z"),
      source: "manual",
    });
    await insertOutcomeSnapshotAt(storage, child.id, new Date("2026-06-28T12:00:00.000Z"), ["visual_schedule"]);
    await insertOutcomeSnapshotAt(storage, child.id, new Date("2026-07-06T12:00:00.000Z"), ["visual_schedule"]);
    // ADR-019 / package 2: neglect also requires the idea in the care plan now.
    await storage.replaceCarePlanItems(
      child.id,
      [{ childId: child.id, goalText: "Goal", reviewDate: now, status: "active", source: "rule_engine", interventionId: "visual_schedule" }] as never,
      { actorUserId: caregiver.id },
    );

    const result = await evaluateCrisisTriggers({ childId: child.id, now }, storage);
    const neglect = result.triggered.find((t) => t.triggerType === "recommendation_neglect");
    expect(neglect?.severity).toBe("urgent");
    expect(neglect?.triggerPayload).toMatchObject({
      interventionIds: ["visual_schedule"],
      daysSinceRecommended: 10,
      firstSeenAt: "2026-06-28T12:00:00.000Z",
    });
  });

  it("does not fire when a completion occurred after the first persistent snapshot", async () => {
    const storage = new MemoryStorage();
    const now = new Date("2026-07-08T12:00:00.000Z");
    const caregiver = await storage.createUser({
      email: "c9@example.com",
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

    await insertOutcomeSnapshotAt(storage, child.id, new Date("2026-06-28T12:00:00.000Z"), ["visual_schedule"]);
    await insertOutcomeSnapshotAt(storage, child.id, new Date("2026-07-06T12:00:00.000Z"), ["visual_schedule"]);
    // Completion after the recommendation was first seen — should clear neglect
    await storage.recordInterventionCompletion(child.id, {
      interventionId: "visual_schedule",
      completedAt: new Date("2026-07-01T12:00:00.000Z"),
      source: "manual",
    });

    const result = await evaluateCrisisTriggers({ childId: child.id, now }, storage);
    expect(result.triggered.some((t) => t.triggerType === "recommendation_neglect")).toBe(false);
  });
});

describe("deliverCrisisAlert", () => {
  beforeEach(() => resetStorageForTests());

  it("queues in-app delivery as pending, not delivered", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c6@example.com",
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

    const deliveries = await storage.listFailedCrisisEmailDeliveries();
    void deliveries;
    const inApp = (storage as any).crisisAlertDeliveriesList as Array<{ channel: string; status: string }>;
    expect(inApp.some((d) => d.channel === "in_app" && d.status === "pending")).toBe(true);
    expect(inApp.some((d) => d.channel === "in_app" && d.status === "delivered")).toBe(false);
  });
});
