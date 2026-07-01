import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../server/storage";
import { loadBehaviorRecommendations } from "../../server/behaviorPhase3";

function daysAgo(n: number): Date {
  const d = new Date();
  d.setUTCHours(10, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - n);
  return d;
}

function highAbc(childId: number, daysBack: number): Parameters<MemoryStorage["createBehaviorEvent"]>[0] {
  return {
    childId,
    antecedent: "math worksheet",
    behavior: "leave seat",
    consequence: "break offered",
    severity: "high",
    contextTags: [],
    notes: null,
    occurredAt: daysAgo(daysBack),
  };
}

describe("recommendations cross-child isolation (L3)", () => {
  it("child A ABC events do not affect child B pattern recommendations", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "iso@example.com",
      passwordHash: "x",
      name: "Caregiver",
      role: "caregiver",
    } as any);

    const childA = await storage.createChildProfile({
      userId: caregiver.id,
      name: "A",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    const childB = await storage.createChildProfile({
      userId: caregiver.id,
      name: "B",
      avatar: "b.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });

    for (const day of [3, 4, 5, 12, 14]) {
      await storage.createBehaviorEvent(highAbc(childA.id, day));
    }

    const recsA = await loadBehaviorRecommendations(storage, childA.id, 28);
    const recsB = await loadBehaviorRecommendations(storage, childB.id, 28);

    expect(recsA.patterns.length).toBeGreaterThan(0);
    expect(recsB.patterns).toHaveLength(0);
    expect(recsB.recommendations).toHaveLength(0);
  });
});
