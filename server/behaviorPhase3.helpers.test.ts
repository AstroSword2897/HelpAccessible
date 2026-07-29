import { describe, expect, it } from "vitest";
import { MemoryStorage } from "./storage";
import {
  buildRecommendationEngineContext,
  severityCountsFromAbcEvents,
} from "./behaviorPhase3";
import type { BehaviorEvent } from "@shared/schema";

const FIXED = new Date("2026-05-28T12:00:00.000Z");

function abc(partial: Partial<BehaviorEvent> & Pick<BehaviorEvent, "id" | "severity">): BehaviorEvent {
  return {
    childId: 1,
    antecedent: "noise",
    behavior: "covering ears",
    consequence: "quiet space",
    contextTags: [],
    notes: null,
    occurredAt: FIXED,
    createdAt: FIXED,
    ...partial,
  };
}

describe("severityCountsFromAbcEvents", () => {
  it("counts low/medium/high and ignores other values", () => {
    const counts = severityCountsFromAbcEvents([
      abc({ id: 1, severity: "low" }),
      abc({ id: 2, severity: "medium" }),
      abc({ id: 3, severity: "high" }),
      abc({ id: 4, severity: "high" }),
      abc({ id: 5, severity: "unknown" as BehaviorEvent["severity"] }),
    ]);
    expect(counts).toEqual({ low: 1, medium: 1, high: 2 });
  });
});

describe("buildRecommendationEngineContext", () => {
  it("aggregates completions and recommendation snapshot counts", async () => {
    const storage = new MemoryStorage();
    await storage.recordInterventionCompletion(1, {
      interventionId: "ENABLE_REGULATION_MODE",
      completedAt: new Date("2026-05-20T12:00:00.000Z"),
    });
    await storage.insertOutcomeSnapshot(1, {
      windowDays: 28,
      patternIds: ["SEVERITY_RISING"],
      severityCounts: { low: 0, medium: 0, high: 2 },
      abcEventCount: 2,
      recommendationIds: ["ENABLE_REGULATION_MODE", "PREPARE_QUIET_SPACE"],
    });

    const ctx = await buildRecommendationEngineContext(storage, 1, 28, FIXED);

    expect(ctx.completionCountsSince28d?.ENABLE_REGULATION_MODE).toBe(1);
    expect(ctx.recommendationCountsSince28d?.ENABLE_REGULATION_MODE).toBe(1);
    expect(ctx.recommendationCountsSince28d?.PREPARE_QUIET_SPACE).toBe(1);
    expect(ctx.lastCompletedAtByIntervention?.ENABLE_REGULATION_MODE).toBe(
      new Date("2026-05-20T12:00:00.000Z").toISOString(),
    );
    expect(ctx.now).toEqual(FIXED);
  });
});
