/** @vitest-environment node */
// ADR-019 / Package 2 (P0-6): recommendation_neglect reads ideas the caregiver ADOPTED (in the care plan at each
// snapshot), never every generated idea. An unseen, unselected or gate-refused idea can never be "neglected".
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "./storage";
import { evaluateCrisisTriggers } from "./crisisEngine";
import type { RecommendationLineage } from "@shared/behavior/feedbackContract";

const NOW = new Date("2026-07-08T12:00:00.000Z");
const EMPTY: RecommendationLineage = { displayed: [], selected: [], gateAllowed: [], gateRefused: [], applied: [], inPlan: [] };

async function seed(lineage: RecommendationLineage, generated: string[], livePlan: Array<{ interventionId: string; status: string }> = []) {
  const storage = new MemoryStorage();
  const caregiver = await storage.createUser({ email: `neglect-${Math.random()}@ex.com`, passwordHash: "x", name: "C", role: "caregiver" });
  const child = await storage.createChildProfile({ userId: caregiver.id, name: "K", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
  for (const at of ["2026-06-28T12:00:00.000Z", "2026-07-06T12:00:00.000Z"]) {
    await storage.insertOutcomeSnapshot(child.id, {
      windowDays: 28, patternIds: [], severityCounts: { low: 0, medium: 0, high: 0 }, abcEventCount: 0,
      recommendationIds: generated, adherence7d: null, recommendationLineage: lineage,
    });
    const rows = (storage as unknown as { outcomeSnapshotsList: Array<{ snapshotAt: Date; createdAt: Date }> }).outcomeSnapshotsList;
    rows[rows.length - 1].snapshotAt = new Date(at);
    rows[rows.length - 1].createdAt = new Date(at);
  }
  if (livePlan.length > 0) {
    await storage.replaceCarePlanItems(
      child.id,
      livePlan.map((p) => ({ childId: child.id, goalText: "Goal", reviewDate: NOW, status: p.status, source: "rule_engine", interventionId: p.interventionId })) as never,
      { actorUserId: caregiver.id },
    );
  }
  return { storage, childId: child.id };
}

describe("recommendation_neglect and recommendation lineage", () => {
  it("an idea that was only generated (never adopted) is never neglected", async () => {
    const { storage, childId } = await seed({ ...EMPTY, displayed: ["visual_schedule"], gateRefused: ["visual_schedule"] }, ["visual_schedule"]);
    const result = await evaluateCrisisTriggers({ childId, now: NOW }, storage);
    expect(result.triggered.some((t) => t.triggerType === "recommendation_neglect")).toBe(false);
  });

  it("an adopted idea, in the plan at both snapshots, still in the plan and not tried since, is still flagged", async () => {
    const { storage, childId } = await seed({ ...EMPTY, inPlan: ["visual_schedule"] }, ["visual_schedule"], [
      { interventionId: "visual_schedule", status: "active" },
    ]);
    const result = await evaluateCrisisTriggers({ childId, now: NOW }, storage);
    expect(result.triggered.some((t) => t.triggerType === "recommendation_neglect")).toBe(true);
  });

  // Review of package 2: snapshots are written only on apply, so an idea removed from the plan since the last apply
  // must not be flagged. Neglect also requires the idea to be in the care plan now.
  it("an idea removed from the plan since the snapshots is not flagged", async () => {
    const { storage, childId } = await seed({ ...EMPTY, inPlan: ["visual_schedule"] }, ["visual_schedule"], [
      { interventionId: "visual_schedule", status: "archived" },
    ]);
    const result = await evaluateCrisisTriggers({ childId, now: NOW }, storage);
    expect(result.triggered.some((t) => t.triggerType === "recommendation_neglect")).toBe(false);
  });
});
