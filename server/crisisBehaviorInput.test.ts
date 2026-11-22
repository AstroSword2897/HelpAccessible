import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "./storage";
import { loadCrisisPatternInput } from "./crisisBehaviorInput";
import { loadBehaviorRecommendations } from "./behaviorPhase3";
import { addDays } from "@shared/behavior/primitives";

describe("loadCrisisPatternInput", () => {
  afterEach(() => vi.useRealTimers());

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
    // loadBehaviorRecommendations reads the clock; pin it so both loaders use the fixture's window.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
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
    // M4: with no tablet data there is no Talk channel, so LOW_RECOVERY_RATE abstains; the data gap is what is shown.
    expect(crisisInput.patterns.map((p) => p.patternId)).toEqual([
      "A_B_HIGH_CORRELATION_ESCALATING",
      "INTERACTION_DATA_GAP",
    ]);

    // Restore the caller's setting afterwards; delete it only if it was originally unset.
    const originalLoader = process.env.BEHAVIOR_WINDOW_LOADER;
    process.env.BEHAVIOR_WINDOW_LOADER = "legacy";
    let recs: Awaited<ReturnType<typeof loadBehaviorRecommendations>>;
    try {
      recs = await loadBehaviorRecommendations(storage, child.id, 28);
    } finally {
      if (originalLoader === undefined) delete process.env.BEHAVIOR_WINDOW_LOADER;
      else process.env.BEHAVIOR_WINDOW_LOADER = originalLoader;
    }
    // Crisis evaluation must see exactly what the caregiver recommendations see.
    expect(crisisInput.patterns.map((p) => p.patternId)).toEqual(recs.patterns.map((p) => p.patternId));
    expect(crisisInput.metricsDigest.abcEventCount).toBe(recs.metricsDigest.abcEventCount);
  });
});
