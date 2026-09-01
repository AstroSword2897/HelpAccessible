import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../storage";
import { loadPipelineEvents } from "../../behaviorPhase3";
import { addDays } from "@shared/behavior/primitives";

describe("DatabaseStorage window pagination", () => {
  it.skipIf(!process.env.DATABASE_URL)("cursor pagination matches MemoryStorage semantics", async () => {
    const { DatabaseStorage } = await import("../DatabaseStorage");
    const storage = new DatabaseStorage();
    const user = await storage.createUser({
      email: `window-db-${Date.now()}@test.com`,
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
    for (let i = 0; i < 12; i++) {
      await storage.createBehaviorEvent({
        childId: child.id,
        antecedent: `A${i}`,
        behavior: `B${i}`,
        consequence: "C",
        severity: "medium",
        occurredAt: addDays(now, -i),
      });
    }
    const loaded = await loadPipelineEvents(storage, child.id, 28, now, { cap: 8, pageSize: 3 });
    expect(loaded.behaviorEvents).toHaveLength(8);
    expect(loaded.loadMeta.eventsTruncated).toBe(true);
    expect(loaded.loadMeta.eventsInWindowAbc).toBe(12);
  });
});
