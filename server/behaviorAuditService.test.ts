import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "./storage";
import {
  applyRecommendationsWithAudit,
  clearIdempotencyMemory,
  checkIdempotencyDuplicate,
} from "./behaviorAuditService";
import { FIXED_NOW } from "@shared/behavior/engine/fixtures/goldenMaster";

describe("BehaviorAuditService", () => {
  it("atomic apply inserts care plan and snapshot together", async () => {
    clearIdempotencyMemory();
    const storage = new MemoryStorage();
    const result = await applyRecommendationsWithAudit(storage, {
      childId: 1,
      items: [
        {
          goalText: "Test regulation goal",
          interventionId: "ENABLE_REGULATION_MODE",
          sourcePatternId: "SEVERITY_RISING",
          sourceRuleId: "SEVERITY_RISING→ENABLE_REGULATION_MODE",
          reviewDate: FIXED_NOW,
          status: "active",
          source: "rule_engine",
          goalTextVersion: "1.0.0",
        },
      ],
      snapshot: {
        windowDays: 28,
        patternIds: ["SEVERITY_RISING"],
        severityCounts: { low: 0, medium: 0, high: 2 },
        abcEventCount: 2,
        recommendationIds: ["ENABLE_REGULATION_MODE"],
        adherence7d: null,
      },
      idempotencyKey: "test-key-1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.inserted).toHaveLength(1);
    const snapshots = await storage.listOutcomeSnapshots(1);
    expect(snapshots.length).toBe(1);
  });

  it("rejects duplicate idempotency key", async () => {
    clearIdempotencyMemory();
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
      idempotencyKey: "dup-key",
    };

    await applyRecommendationsWithAudit(storage, input);
    const second = await applyRecommendationsWithAudit(storage, input);
    expect(second.ok).toBe(false);
    if (second.ok) return;
    expect(second.reason).toBe("duplicate");
  });

  it("rollback leaves no orphan snapshot on apply failure", async () => {
    clearIdempotencyMemory();
    const storage = new MemoryStorage();
    vi.spyOn(storage, "insertOutcomeSnapshot").mockRejectedValueOnce(new Error("snapshot fail"));

    const result = await applyRecommendationsWithAudit(storage, {
      childId: 1,
      items: [
        {
          goalText: "Should rollback",
          interventionId: "ENABLE_REGULATION_MODE",
          sourcePatternId: "SEVERITY_RISING",
          sourceRuleId: "SEVERITY_RISING→ENABLE_REGULATION_MODE",
          reviewDate: FIXED_NOW,
          status: "active",
          source: "rule_engine",
          goalTextVersion: "1.0.0",
        },
      ],
      snapshot: {
        windowDays: 28,
        patternIds: ["SEVERITY_RISING"],
        severityCounts: { low: 0, medium: 0, high: 1 },
        abcEventCount: 1,
        recommendationIds: ["ENABLE_REGULATION_MODE"],
        adherence7d: null,
      },
      idempotencyKey: "rollback-test",
    });

    expect(result.ok).toBe(false);
    const items = await storage.listCarePlanItems(1);
    expect(items).toHaveLength(0);
    const snapshots = await storage.listOutcomeSnapshots(1);
    expect(snapshots).toHaveLength(0);
    vi.restoreAllMocks();
  });
});

describe("idempotency memory", () => {
  it("tracks keys per child", () => {
    clearIdempotencyMemory();
    expect(checkIdempotencyDuplicate("k1", 1)).toBe(false);
  });
});
