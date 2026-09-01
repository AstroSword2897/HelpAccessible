import { describe, expect, it } from "vitest";
import { MemoryStorage } from "./storage";
import { loadPipelineEvents } from "./behaviorPhase3";
import { addDays } from "@shared/behavior/primitives";

describe("loadPipelineEvents window loader", () => {
  it("loads all in-window events when under cap and sets truncation flags", async () => {
    const storage = new MemoryStorage();
    const user = await storage.createUser({
      email: "window@test.com",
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
    expect(loaded.loadMeta.eventsLoadedAbc).toBe(8);
    expect(loaded.loadMeta.eventsInWindowAbc).toBe(12);
  });

  it("marks truncated when the window has cap+1 events", async () => {
    const storage = new MemoryStorage();
    const user = await storage.createUser({
      email: "window9@test.com",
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
    for (let i = 0; i < 9; i++) {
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
    expect(loaded.loadMeta.eventsInWindowAbc).toBe(9);
  });

  it("does not truncate when count is below cap", async () => {
    const storage = new MemoryStorage();
    const user = await storage.createUser({
      email: "window2@test.com",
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
        antecedent: `A${i}`,
        behavior: `B${i}`,
        consequence: "C",
        severity: "low",
        occurredAt: addDays(now, -i),
      });
    }
    const loaded = await loadPipelineEvents(storage, child.id, 28, now, { cap: 500, pageSize: 3 });
    expect(loaded.loadMeta.eventsTruncated).toBe(false);
    expect(loaded.loadMeta.eventsLoadedAbc).toBe(5);
    expect(loaded.loadMeta.eventsInWindowAbc).toBe(5);
  });
});
