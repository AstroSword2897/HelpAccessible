/**
 * Owner review of #278 (Gate 2 safe failure, owner decisions 2026-11-21), end to end through the production loader:
 * - a busy Talk user is not blanked because the tablet history hit the cap (probe: 5 ABC + 250 taps gave 0);
 * - a cut-off ABC history still abstains;
 * - with no ABC entries, tablet-based patterns still run, with a warning (the approved M6 behaviour).
 */
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "./storage";
import { loadBehaviorRecommendations } from "./behaviorPhase3";

const DAY = 86_400_000;

async function seedChild(storage: MemoryStorage) {
  const user = await storage.createUser({ email: `mq${Math.random()}@test.com`, passwordHash: "h", name: "T", role: "caregiver" });
  const child = await storage.createChildProfile({
    userId: user.id, name: "C", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
  return child.id;
}

async function seedAbc(storage: MemoryStorage, childId: number, count: number) {
  for (let i = 0; i < count; i++) {
    await storage.createBehaviorEvent({
      childId, antecedent: "transition", behavior: "hitting", consequence: "removed", severity: "high",
      contextTags: ["transition"], notes: null, occurredAt: new Date(Date.now() - (1 + (i % 20)) * DAY - i * 60_000),
    });
  }
}

async function seedTablet(storage: MemoryStorage, childId: number, eventType: string, count: number) {
  await storage.ingestTabletEvents(
    childId,
    Array.from({ length: count }, (_, i) => ({
      clientEventId: `${eventType}-${childId}-${i}`,
      eventType,
      payload: { tileId: "t" },
      occurredAt: new Date(Date.now() - (i % 25) * DAY - i * 1000),
    })) as Parameters<MemoryStorage["ingestTabletEvents"]>[1],
  );
}

describe("measurement quality through the production loader", () => {
  it("a busy Talk user (5 ABC entries, 250 taps in 25 days) still gets recommendations; the tablet cap is a warning", async () => {
    const storage = new MemoryStorage();
    const childId = await seedChild(storage);
    await seedAbc(storage, childId, 5);
    await seedTablet(storage, childId, "communication_tap", 250);

    const recs = await loadBehaviorRecommendations(storage, childId, 28, { includeEngineTrace: true });

    expect(recs.measurementQuality.status).toBe("sufficient");
    expect(recs.patterns.length).toBeGreaterThan(0);
    expect(recs.recommendations.length).toBeGreaterThan(0);
    expect(recs.engineTrace?.warnings).toEqual(expect.arrayContaining(["EVENTS_TRUNCATED", "TABLET_EVENTS_TRUNCATED"]));
  });

  it("ABC entries beyond the loader's cap abstain: no patterns or recommendations", async () => {
    const storage = new MemoryStorage();
    const childId = await seedChild(storage);
    await seedAbc(storage, childId, 205);

    const recs = await loadBehaviorRecommendations(storage, childId, 28);

    expect(recs.measurementQuality.status).toBe("abstained");
    expect(recs.measurementQuality.abstentionReasons).toEqual(["EVENTS_TRUNCATED"]);
    expect(recs.patterns).toEqual([]);
    expect(recs.recommendations).toEqual([]);
  });

  it("with no ABC entries, tablet-based patterns still run, with a warning", async () => {
    const storage = new MemoryStorage();
    const childId = await seedChild(storage);
    await seedTablet(storage, childId, "regulation_enter_requested", 2);

    const recs = await loadBehaviorRecommendations(storage, childId, 28, { includeEngineTrace: true });

    expect(recs.measurementQuality.status).toBe("sufficient");
    expect(recs.patterns.map((p) => p.patternId)).toContain("REGULATION_REQUESTS_FREQUENT");
    expect(recs.engineTrace?.warnings).toContain("NO_INTERVENTION_OBSERVATIONS");
  });
});
