import { describe, expect, it } from "vitest";
import { MemoryStorage } from "./storage";
import { applyRecommendationsWithAudit } from "./behaviorAuditService";
import { pipelineCacheKeyForInput } from "./behaviorPipelineCache";
import { FIXED_NOW } from "@shared/behavior/engine/fixtures/goldenMaster";

describe("failure injection — defined behavior", () => {
  it("idempotency insert conflict returns duplicate without throwing", async () => {
    const storage = new MemoryStorage();
    const input = {
      childId: 1,
      items: [] as [],
      snapshot: {
        windowDays: 28,
        patternIds: [],
        severityCounts: { low: 0, medium: 0, high: 0 },
        abcEventCount: 0,
        recommendationIds: [],
        adherence7d: null,
      },
      idempotencyKey: "fail-inject-key-xxxx",
    };
    expect((await applyRecommendationsWithAudit(storage, input)).ok).toBe(true);
    const second = await applyRecommendationsWithAudit(storage, input);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe("duplicate");
  });

  it("pipeline cache key changes after source mutation (revision bump)", async () => {
    const storage = new MemoryStorage();
    const user = await storage.createUser({
      email: "rev@test.com",
      passwordHash: "h",
      name: "R",
      role: "caregiver",
    });
    const child = await storage.createChildProfile({
      userId: user.id,
      name: "C",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
    const before = child.behaviorDataRevision;
    const keyBefore = pipelineCacheKeyForInput({
      childId: child.id,
      behaviorEvents: [],
      tabletEvents: [],
      windowDays: 28,
      behaviorDataRevision: before,
    });
    await storage.createBehaviorEvent({
      childId: child.id,
      antecedent: "A",
      behavior: "B",
      consequence: "C",
      severity: "low",
      occurredAt: FIXED_NOW,
    });
    const after = (await storage.getChildProfile(child.id))!.behaviorDataRevision;
    expect(after).toBeGreaterThan(before);
    const keyAfter = pipelineCacheKeyForInput({
      childId: child.id,
      behaviorEvents: [],
      tabletEvents: [],
      windowDays: 28,
      behaviorDataRevision: after,
    });
    expect(keyAfter).not.toBe(keyBefore);
  });

  it("care-plan replace writes audit snapshot in the same call", async () => {
    const storage = new MemoryStorage();
    const user = await storage.createUser({
      email: "audit@test.com",
      passwordHash: "h",
      name: "A",
      role: "caregiver",
    });
    const child = await storage.createChildProfile({
      userId: user.id,
      name: "C",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
    await storage.replaceCarePlanItems(
      child.id,
      [
        {
          childId: child.id,
          goalText: "Keep me",
          reviewDate: FIXED_NOW,
          status: "active",
          source: "manual",
        },
      ],
      { actorUserId: user.id },
    );
    expect(storage.carePlanReplaceAuditList).toHaveLength(1);
    expect(storage.carePlanReplaceAuditList[0].newItemCount).toBe(1);
    expect((storage.carePlanReplaceAuditList[0].newItemsJson[0] as { goalText: string }).goalText).toBe(
      "Keep me",
    );
  });

  it("rolls back care-plan replace when audit insert fails", async () => {
    const storage = new MemoryStorage();
    const user = await storage.createUser({
      email: "rollback@test.com",
      passwordHash: "h",
      name: "A",
      role: "caregiver",
    });
    const child = await storage.createChildProfile({
      userId: user.id,
      name: "C",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
    await storage.replaceCarePlanItems(child.id, [
      {
        childId: child.id,
        goalText: "Original",
        reviewDate: FIXED_NOW,
        status: "active",
        source: "manual",
      },
    ]);
    const beforeRevision = (await storage.getChildProfile(child.id))!.behaviorDataRevision;
    await expect(
      storage.replaceCarePlanItems(
        child.id,
        [
          {
            childId: child.id,
            goalText: "Should not persist",
            reviewDate: FIXED_NOW,
            status: "active",
            source: "manual",
          },
        ],
        { actorUserId: 0 },
      ),
    ).rejects.toThrow(/care_plan_replace_audit/);
    const items = await storage.listCarePlanItems(child.id);
    expect(items).toHaveLength(1);
    expect(items[0].goalText).toBe("Original");
    expect(storage.carePlanReplaceAuditList).toHaveLength(0);
    expect((await storage.getChildProfile(child.id))!.behaviorDataRevision).toBe(beforeRevision);
  });

  it("deleteBehaviorDataForChild removes non-audit behavior rows", async () => {
    const storage = new MemoryStorage();
    const user = await storage.createUser({
      email: "del@test.com",
      passwordHash: "h",
      name: "D",
      role: "caregiver",
    });
    const child = await storage.createChildProfile({
      userId: user.id,
      name: "C",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
    await storage.createBehaviorEvent({
      childId: child.id,
      antecedent: "A",
      behavior: "B",
      consequence: "C",
      severity: "low",
      occurredAt: FIXED_NOW,
    });
    await storage.deleteBehaviorDataForChild(child.id);
    expect(await storage.listBehaviorEvents(child.id)).toHaveLength(0);
  });
});
