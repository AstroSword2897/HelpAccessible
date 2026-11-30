import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "./storage";
import { loadBehaviorEventsForWindow, loadBehaviorRecommendations, loadPipelineEvents } from "./behaviorPhase3";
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

// READY-1: the default (legacy) loader reads the newest 200 of each kind; its metadata must say when the window holds more.
describe("legacy loader metadata", () => {
  afterEach(() => vi.unstubAllEnvs());

  async function childWith(abc: number, taps: number, now: Date) {
    const storage = new MemoryStorage();
    const user = await storage.createUser({ email: `legacy-${abc}-${taps}@test.com`, passwordHash: "h", name: "L", role: "caregiver" });
    const child = await storage.createChildProfile({ userId: user.id, name: "C", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" } as never);
    for (let i = 0; i < abc; i++) {
      await storage.createBehaviorEvent({ childId: child.id, antecedent: "A", behavior: "B", consequence: "C", severity: "medium", occurredAt: new Date(now.getTime() - (i + 1) * 60_000) });
    }
    if (taps > 0) {
      await storage.ingestTabletEvents(
        child.id,
        Array.from({ length: taps }, (_, i) => ({ childId: child.id, clientEventId: `t-${i}`, eventType: "communication_tap", payload: {}, occurredAt: new Date(now.getTime() - (i + 1) * 60_000) })) as never,
      );
    }
    return { storage, childId: child.id };
  }

  it("states the window's real counts and flags truncation when it holds more than 200", async () => {
    vi.stubEnv("BEHAVIOR_WINDOW_LOADER", "legacy");
    const now = new Date();
    const { storage, childId } = await childWith(230, 210, now);
    const { loadMeta } = await loadBehaviorEventsForWindow(storage, childId, 28, now);
    expect(loadMeta).toMatchObject({ eventsLoadedAbc: 200, eventsInWindowAbc: 230, eventsLoadedTablet: 200, eventsInWindowTablet: 210, eventsTruncated: true, abcEventsTruncated: true });
  });

  it("recommendations built on the slice report the real window and the truncation", async () => {
    vi.stubEnv("BEHAVIOR_WINDOW_LOADER", "legacy");
    const now = new Date();
    const { storage, childId } = await childWith(230, 10, now);
    const recs = await loadBehaviorRecommendations(storage, childId, 28);
    expect(recs.metricsDigest).toMatchObject({ eventsLoadedAbc: 200, eventsInWindowAbc: 230, eventsTruncated: true });
  });

  it("flags truncation when only the taps exceed what was loaded", async () => {
    vi.stubEnv("BEHAVIOR_WINDOW_LOADER", "legacy");
    const now = new Date();
    const { storage, childId } = await childWith(12, 205, now);
    const { loadMeta } = await loadBehaviorEventsForWindow(storage, childId, 28, now);
    // Owner review of #278: a tablet-only cap is flagged, but the ABC history is complete, so the BLM still runs.
    expect(loadMeta).toMatchObject({ eventsInWindowAbc: 12, eventsLoadedTablet: 200, eventsInWindowTablet: 205, eventsTruncated: true, abcEventsTruncated: false });
  });

  it("is not truncated when everything in the window was loaded", async () => {
    vi.stubEnv("BEHAVIOR_WINDOW_LOADER", "legacy");
    const now = new Date();
    const { storage, childId } = await childWith(12, 7, now);
    const { loadMeta } = await loadBehaviorEventsForWindow(storage, childId, 28, now);
    expect(loadMeta).toMatchObject({ eventsInWindowAbc: 12, eventsInWindowTablet: 7, eventsTruncated: false, abcEventsTruncated: false });
  });
});
