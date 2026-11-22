/**
 * M1 (docs/behavior/BLM_MEASUREMENT_FIXES.md): every loader supplies the 2 x windowDays the trend metrics compare,
 * so SEVERITY_RISING can fire on the crisis input and under BEHAVIOR_WINDOW_LOADER=active.
 */
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "./storage";
import { countCurrentWindowHighEvents, loadPipelineEvents } from "./behaviorPhase3";
import { runBehaviorPipeline } from "@shared/behavior/engine/pipeline";
import { addDays } from "@shared/behavior/primitives";

async function childWithTrend(storage: MemoryStorage, now: Date) {
  const user = await storage.createUser({ email: `trend${Math.random()}@test.com`, passwordHash: "h", name: "T", role: "caregiver" });
  const child = await storage.createChildProfile({
    userId: user.id, name: "C", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
  // Prior half [now-56d, now-28d): four low. Recent half: three high.
  for (const d of [36, 38, 40, 42]) {
    await storage.createBehaviorEvent({ childId: child.id, antecedent: "a", behavior: "b", consequence: "c", severity: "low", occurredAt: addDays(now, -d) });
  }
  for (const d of [2, 4, 6]) {
    await storage.createBehaviorEvent({ childId: child.id, antecedent: "a", behavior: "b", consequence: "c", severity: "high", occurredAt: addDays(now, -d) });
  }
  return child.id;
}

describe("M1 loader covers the trend window", () => {
  it("does not count prior-half highs as current-window outcome events", () => {
    const now = new Date("2026-08-30T00:00:00.000Z");
    const events = [
      { severity: "high", occurredAt: addDays(now, -40) },
      { severity: "high", occurredAt: addDays(now, -28) },
      { severity: "high", occurredAt: addDays(now, -2) },
      { severity: "high", occurredAt: addDays(now, 1) },
    ] as Parameters<typeof countCurrentWindowHighEvents>[0];

    expect(countCurrentWindowHighEvents(events, 28, now)).toBe(2);
  });

  it("loads prior-half events, but counts only the window as in-window", async () => {
    const storage = new MemoryStorage();
    const now = new Date("2026-08-30T00:00:00.000Z");
    const childId = await childWithTrend(storage, now);
    const loaded = await loadPipelineEvents(storage, childId, 28, now);
    expect(loaded.behaviorEvents).toHaveLength(7);
    expect(loaded.loadMeta.eventsInWindowAbc).toBe(3);
    expect(loaded.loadMeta.eventsTruncated).toBe(false);
  });

  it("so SEVERITY_RISING fires from the windowed loader (as the crisis input uses it)", async () => {
    const storage = new MemoryStorage();
    const now = new Date("2026-08-30T00:00:00.000Z");
    const childId = await childWithTrend(storage, now);
    const loaded = await loadPipelineEvents(storage, childId, 28, now);
    const r = runBehaviorPipeline({ childId, behaviorEvents: loaded.behaviorEvents, tabletEvents: loaded.tabletEvents, windowDays: 28, now, usePatternRegistry: true });
    expect(r.patterns.find((p) => p.patternId === "SEVERITY_RISING")?.severity).toBe("action");
    // Window metrics still use the window only.
    expect(r.metricsDigest.abcEventCount).toBe(3);
  });

  it("refuses events older than 2 x window", async () => {
    const storage = new MemoryStorage();
    const now = new Date("2026-08-30T00:00:00.000Z");
    const childId = await childWithTrend(storage, now);
    await storage.createBehaviorEvent({ childId, antecedent: "a", behavior: "b", consequence: "c", severity: "high", occurredAt: addDays(now, -70) });
    const loaded = await loadPipelineEvents(storage, childId, 28, now);
    expect(loaded.behaviorEvents).toHaveLength(7);
  });
});
