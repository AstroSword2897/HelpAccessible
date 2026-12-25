/** @vitest-environment node */
/**
 * READY-1 §1: an idea rests after Done for its cooldown. A second Done in that time (a double tap, a retried request)
 * is the same completion: nothing is written, the idea's adaptive effect is not repeated, and the first completion is
 * returned. Runs the real adaptive engine (no mock), so the effect is observable.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { seedFamily, withBehaviorApp, type Request } from "./behaviorTestHarness";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetStorageForTests());

type Completed = { completionId: number; isDuplicate: boolean; cooldownExpiresAt?: string };
const HOUR = 3_600_000;

const complete = async (request: Request, childId: number, interventionId: string, completedAt?: string) => {
  const res = await request("POST", "/api/behavior/interventions/complete", {
    childId,
    interventionId,
    source: "manual",
    ...(completedAt ? { completedAt } : {}),
  });
  expect(res.status).toBe(200);
  return res.json as Completed;
};
const completionsOf = async (childId: number, interventionId: string) =>
  (await storage.getCompletionsSince(childId, new Date(0))).filter((c) => c.interventionId === interventionId);

describe("a second Done while the idea rests (READY-1 §1)", () => {
  it("is recorded once, returns the first completion, and lowers complexity only once", async () => {
    const { caregiver, childId } = await seedFamily("done-twice");
    await (storage as MemoryStorage).updateChildProfile(childId, { complexityLevel: 3 });
    await withBehaviorApp(caregiver, async (request) => {
      const first = await complete(request, childId, "REDUCE_TABLET_COMPLEXITY");
      const second = await complete(request, childId, "REDUCE_TABLET_COMPLEXITY");
      expect(first.isDuplicate).toBe(false);
      expect(second.isDuplicate).toBe(true);
      expect(second.completionId).toBe(first.completionId);
      expect(second.cooldownExpiresAt).toBe(first.cooldownExpiresAt);
    });
    expect(await completionsOf(childId, "REDUCE_TABLET_COMPLEXITY")).toHaveLength(1);
    expect((await storage.getChildProfile(childId))?.complexityLevel).toBe(2);
  });

  it("does not repeat the idea's adaptive effect", async () => {
    // seedFamily already completed ENABLE_REGULATION_MODE a day ago (outside its rest), so use a fresh idea.
    const { caregiver, childId } = await seedFamily("done-adaptive");
    await withBehaviorApp(caregiver, async (request) => {
      await complete(request, childId, "REVIEW_SENSORY_ENVIRONMENT");
      const after = (await storage.listAdaptiveAuditEvents(childId)).length;
      expect(after).toBeGreaterThan(0);
      await complete(request, childId, "REVIEW_SENSORY_ENVIRONMENT");
      expect((await storage.listAdaptiveAuditEvents(childId)).length).toBe(after);
    });
  });

  it("a Done backdated into the rest is the same completion; one before the rest began is new", async () => {
    const { caregiver, childId } = await seedFamily("done-backdated");
    await withBehaviorApp(caregiver, async (request) => {
      const now = await complete(request, childId, "PRE_TRANSITION_VISUAL_SCHEDULE");
      const restMs = Date.parse(now.cooldownExpiresAt!) - Date.now();
      expect((await complete(request, childId, "PRE_TRANSITION_VISUAL_SCHEDULE", new Date(Date.now() - HOUR).toISOString())).isDuplicate).toBe(true);
      const earlier = new Date(Date.now() - restMs - 2 * HOUR).toISOString();
      expect((await complete(request, childId, "PRE_TRANSITION_VISUAL_SCHEDULE", earlier)).isDuplicate).toBe(false);
    });
    expect(await completionsOf(childId, "PRE_TRANSITION_VISUAL_SCHEDULE")).toHaveLength(2);
  });

  it("two Done requests at the same moment record one completion", async () => {
    const { caregiver, childId } = await seedFamily("done-concurrent");
    await withBehaviorApp(caregiver, async (request) => {
      const both = await Promise.all([
        complete(request, childId, "PRE_TRANSITION_VISUAL_SCHEDULE"),
        complete(request, childId, "PRE_TRANSITION_VISUAL_SCHEDULE"),
      ]);
      expect(both.map((r) => r.isDuplicate).sort()).toEqual([false, true]);
    });
    expect(await completionsOf(childId, "PRE_TRANSITION_VISUAL_SCHEDULE")).toHaveLength(1);
  });
});

describe("Done names the right plan item (consolidation package 4)", () => {
  it("refuses a carePlanItemId whose item is for a different idea (422) and records nothing", async () => {
    // seedFamily's plan item is ENABLE_REGULATION_MODE.
    const { caregiver, childId } = await seedFamily("done-wrong-item");
    const [item] = await storage.listCarePlanItems(childId);
    await withBehaviorApp(caregiver, async (request) => {
      const res = await request("POST", "/api/behavior/interventions/complete", {
        childId,
        interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
        source: "manual",
        carePlanItemId: item.id,
      });
      expect(res.status).toBe(422);
      expect(res.json).toMatchObject({ message: expect.stringMatching(/different idea/) });
    });
    expect(await completionsOf(childId, "PRE_TRANSITION_VISUAL_SCHEDULE")).toEqual([]);
  });

  it("records a Done against the plan item for the same idea", async () => {
    const { caregiver, childId } = await seedFamily("done-right-item");
    const [item] = await storage.listCarePlanItems(childId);
    await withBehaviorApp(caregiver, async (request) => {
      const res = await request("POST", "/api/behavior/interventions/complete", {
        childId,
        interventionId: "ENABLE_REGULATION_MODE",
        source: "manual",
        completedAt: new Date(Date.now() - 30 * 24 * HOUR).toISOString(),
        carePlanItemId: item.id,
      });
      expect(res.status).toBe(200);
    });
    const done = await completionsOf(childId, "ENABLE_REGULATION_MODE");
    expect(done.map((c) => c.carePlanItemId)).toContain(item.id);
  });
});

describe("the rest after Done is the rest the engine applies (DONE-2)", () => {
  type Recs = {
    recommendations: Array<{ interventionId: string }>;
    suppressed: Array<{ interventionId: string; reason: string; until?: string }>;
  };
  /** Three identical entries, two rated high: only A_B_HIGH_CORRELATION_ESCALATING (12 h) suggests the schedule. */
  const logSameTransitionThreeTimes = async (childId: number) => {
    for (const severity of ["high", "high", "medium"] as const) {
      await storage.createBehaviorEvent({
        childId,
        antecedent: "Told it was time to turn off the iPad",
        behavior: "Screamed and threw the iPad",
        consequence: "Gave five more minutes",
        severity,
        contextTags: [],
        notes: null,
        occurredAt: new Date(Date.now() - 2 * HOUR),
      });
    }
  };

  it("tells the caregiver the same date the suggestions then show, 12 hours on", async () => {
    const { caregiver, childId } = await seedFamily("rest-12h");
    await logSameTransitionThreeTimes(childId);
    await withBehaviorApp(caregiver, async (request) => {
      const before = (await request("GET", `/api/behavior/recommendations?childId=${childId}`)).json as Recs;
      expect(before.recommendations.map((r) => r.interventionId)).toContain("PRE_TRANSITION_VISUAL_SCHEDULE");

      const done = await complete(request, childId, "PRE_TRANSITION_VISUAL_SCHEDULE");
      const after = (await request("GET", `/api/behavior/recommendations?childId=${childId}`)).json as Recs;
      const resting = after.suppressed.filter((s) => s.interventionId === "PRE_TRANSITION_VISUAL_SCHEDULE");
      expect(resting.map((s) => s.reason)).toEqual(["cooldown"]);

      const restHours = (Date.parse(done.cooldownExpiresAt!) - Date.now()) / HOUR;
      expect(restHours).toBeGreaterThan(11.9);
      expect(restHours).toBeLessThanOrEqual(12);
      expect(Math.abs(Date.parse(done.cooldownExpiresAt!) - Date.parse(resting[0].until!))).toBeLessThan(60_000);
    });
  });

  it("when two active rules suggest the idea (6 h and 12 h), it rests for the shorter one", async () => {
    const { caregiver, childId } = await seedFamily("rest-two-rules");
    // Calm entries in the earlier 28 days, then two loud high ones: severity rising (6 h) and a repeated "noise" tag (12 h).
    const entry = (severity: "low" | "high", daysAgo: number, contextTags: string[]) =>
      storage.createBehaviorEvent({
        childId,
        antecedent: `entry ${daysAgo}`,
        behavior: `behavior ${daysAgo}`,
        consequence: "none",
        severity,
        contextTags,
        notes: null,
        occurredAt: new Date(Date.now() - daysAgo * 24 * HOUR),
      });
    for (const d of [40, 39, 38]) await entry("low", d, []);
    for (const d of [3, 1]) await entry("high", d, ["noise"]);
    await withBehaviorApp(caregiver, async (request) => {
      type Traced = { recommendations: Array<{ interventionId: string; trace: Array<{ patternId: string }> }> };
      const before = (await request("GET", `/api/behavior/recommendations?childId=${childId}`)).json as Traced;
      const log = before.recommendations.find((r) => r.interventionId === "LOG_ABC_WITH_CONTEXT_TAGS");
      expect(log?.trace.map((t) => t.patternId).sort()).toEqual(["HIGH_CONTEXT_TAG_LOAD", "SEVERITY_RISING"]);

      const done = await complete(request, childId, "LOG_ABC_WITH_CONTEXT_TAGS");
      const restHours = (Date.parse(done.cooldownExpiresAt!) - Date.now()) / HOUR;
      expect(restHours).toBeGreaterThan(5.9);
      expect(restHours).toBeLessThanOrEqual(6);
    });
  });

  it("a Done after the idea has come back is a new completion", async () => {
    const { caregiver, childId } = await seedFamily("rest-back");
    await logSameTransitionThreeTimes(childId);
    await withBehaviorApp(caregiver, async (request) => {
      const first = await complete(request, childId, "PRE_TRANSITION_VISUAL_SCHEDULE", new Date(Date.now() - 13 * HOUR).toISOString());
      expect(first.isDuplicate).toBe(false);
      const again = await complete(request, childId, "PRE_TRANSITION_VISUAL_SCHEDULE");
      expect(again.isDuplicate).toBe(false);
    });
    expect(await completionsOf(childId, "PRE_TRANSITION_VISUAL_SCHEDULE")).toHaveLength(2);
  });

  it("if the suggestions can't be loaded, the Done is still recorded with the longest rest (24 h)", async () => {
    const { caregiver, childId } = await seedFamily("rest-load-fails");
    await logSameTransitionThreeTimes(childId);
    const spy = vi.spyOn(storage, "listOutcomeSnapshots").mockRejectedValueOnce(new Error("snapshot read failed"));
    try {
      await withBehaviorApp(caregiver, async (request) => {
        const done = await complete(request, childId, "PRE_TRANSITION_VISUAL_SCHEDULE");
        expect(spy).toHaveBeenCalled();
        expect(done.isDuplicate).toBe(false);
        const restHours = (Date.parse(done.cooldownExpiresAt!) - Date.now()) / HOUR;
        expect(restHours).toBeGreaterThan(23.9);
        expect(restHours).toBeLessThanOrEqual(24);
      });
    } finally {
      spy.mockRestore();
    }
    expect(await completionsOf(childId, "PRE_TRANSITION_VISUAL_SCHEDULE")).toHaveLength(1);
  });

  it("an idea no active pattern suggests still rests for its longest cooldown (24 h)", async () => {
    const { caregiver, childId } = await seedFamily("rest-fallback");
    await withBehaviorApp(caregiver, async (request) => {
      const before = (await request("GET", `/api/behavior/recommendations?childId=${childId}`)).json as Recs;
      expect(before.recommendations.map((r) => r.interventionId)).not.toContain("PRE_TRANSITION_VISUAL_SCHEDULE");
      const done = await complete(request, childId, "PRE_TRANSITION_VISUAL_SCHEDULE");
      const restHours = (Date.parse(done.cooldownExpiresAt!) - Date.now()) / HOUR;
      expect(restHours).toBeGreaterThan(23.9);
      expect(restHours).toBeLessThanOrEqual(24);
    });
  });
});
