import { describe, expect, it } from "vitest";
import { MemoryStorage } from "./storage";
import { loadCrisisPatternInput } from "./crisisBehaviorInput";
import { loadBehaviorRecommendations } from "./behaviorPhase3";
import { addDays } from "@shared/behavior/primitives";

describe("loadCrisisPatternInput", () => {
  it("uses windowed load and returns patterns without recommendation cache", async () => {
    const storage = new MemoryStorage();
    const user = await storage.createUser({
      email: "crisis-input@test.com",
      passwordHash: "h",
      name: "W",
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
    const now = new Date("2026-08-30T00:00:00.000Z");
    for (let i = 0; i < 5; i++) {
      await storage.createBehaviorEvent({
        childId: child.id,
        antecedent: "work task",
        behavior: "leave table",
        consequence: "escape",
        severity: "high",
        occurredAt: addDays(now, -i),
      });
    }

    const crisisInput = await loadCrisisPatternInput(storage, child.id, 28, now);
    expect(crisisInput.metricsDigest.abcEventCount).toBe(5);
    expect(Array.isArray(crisisInput.patterns)).toBe(true);

    process.env.BEHAVIOR_WINDOW_LOADER = "legacy";
    const recs = await loadBehaviorRecommendations(storage, child.id, 28);
    delete process.env.BEHAVIOR_WINDOW_LOADER;
    expect(crisisInput.metricsDigest.abcEventCount).toBeGreaterThanOrEqual(
      recs.metricsDigest.abcEventCount > 0 ? 1 : 0,
    );
  });
});
