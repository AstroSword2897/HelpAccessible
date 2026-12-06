/** @vitest-environment node */
/**
 * READY-1 §1: an idea rests after Done for its cooldown. A second Done in that time (a double tap, a retried request)
 * is the same completion: nothing is written, the idea's adaptive effect is not repeated, and the first completion is
 * returned. Runs the real adaptive engine (no mock), so the effect is observable.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
