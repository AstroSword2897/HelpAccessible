/** @vitest-environment node */
/**
 * C-2 §3.1: each recommendation's feedback carries its suggested target (the care-plan goal) and its next
 * check date (the care-plan review date), from that intervention's own care-plan item.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { clearIdempotencyMemory } from "../behaviorAuditService";
import { GOAL_TEXT_TEMPLATES } from "@shared/behavior/carePlanPatch";
import type { InterventionId } from "@shared/behavior/interventionCatalog";
import { seedFamily, withBehaviorApp } from "./behaviorTestHarness";

vi.mock("../adaptiveEngine", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../adaptiveEngine")>()),
  applyAdaptiveEvent: vi.fn(async () => undefined),
  reconcileAdaptiveBaseline: vi.fn(async () => undefined),
}));
vi.mock("../registerPhase4Routes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../registerPhase4Routes")>()),
  runCrisisEvaluationForChildWithDelivery: vi.fn(async () => undefined),
}));

type Rec = {
  interventionId: InterventionId;
  rank: number;
  feedback?: { status: string; suggestedTarget?: string; nextReviewAt?: string };
};

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  clearIdempotencyMemory();
});

describe("recommendation feedback carries the target and the next check (C-2 §3.1)", () => {
  it("an applied intervention shows its plan goal and review date; one not yet applied shows the template goal only", async () => {
    const fam = await seedFamily("fb");
    await storage.replaceCarePlanItems(fam.childId, []);
    for (const daysAgo of [3, 4, 5, 12, 14]) {
      await (storage as MemoryStorage).createBehaviorEvent({
        childId: fam.childId,
        antecedent: "transition",
        behavior: "hitting",
        consequence: "removed",
        severity: "high",
        contextTags: ["transition"],
        notes: null,
        occurredAt: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000),
      });
    }

    await withBehaviorApp(fam.caregiver, async (request) => {
      const before = (await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`)).json as { recommendations: Rec[] };
      expect(before.recommendations.length).toBeGreaterThan(1);
      const first = before.recommendations[0];
      expect(first.feedback).toMatchObject({ status: "new", suggestedTarget: GOAL_TEXT_TEMPLATES[first.interventionId] });
      expect(first.feedback?.nextReviewAt).toBeUndefined();

      const applied = await request("POST", "/api/care-plan/apply-recommendations", {
        childId: fam.childId,
        recommendationRanks: [first.rank],
        idempotencyKey: `feedback-${fam.childId}`,
      });
      expect(applied.status).toBe(200);
      const item = (await storage.listCarePlanItems(fam.childId)).find((i) => i.interventionId === first.interventionId)!;

      const after = (await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`)).json as { recommendations: Rec[] };
      const inPlan = after.recommendations.find((r) => r.interventionId === first.interventionId)!;
      expect(inPlan.feedback).toMatchObject({
        status: "in_plan",
        suggestedTarget: item.goalText,
        nextReviewAt: new Date(item.reviewDate as Date).toISOString().slice(0, 10),
      });
      const notApplied = after.recommendations.find((r) => r.interventionId !== first.interventionId)!;
      expect(notApplied.feedback?.nextReviewAt).toBeUndefined();
    });
  });
});
