// Consolidation package 4 (docs/behavior/CAREGIVER_GUIDANCE.md §1): which plan items sit in "In your plan" or
// "Needs review", which recommendations are new, and when the assessment and the tablet disagree.
import { describe, expect, it } from "vitest";
import {
  complexityMismatch,
  newIdeas,
  nextEmptyMessage,
  placePlanItems,
  type GuidanceReport,
  type PlanItemInput,
} from "./caregiverGuidance";

const item = (id: number, interventionId: string | null, extra: Partial<PlanItemInput> = {}): PlanItemInput => ({
  id,
  interventionId,
  goalText: `goal ${id}`,
  reviewDate: "2026-12-01T00:00:00.000Z",
  status: "active",
  ...extra,
});
const report = (interventionId: string, r: GuidanceReport["report"], reportedAt: string): GuidanceReport => ({
  interventionId,
  carePlanItemId: null,
  report: r,
  reportedAt,
});
const place = (items: PlanItemInput[], opts: Partial<Parameters<typeof placePlanItems>[0]> = {}) =>
  placePlanItems({ items, feedbackByIntervention: {}, reports: [], lastCompletedByIntervention: {}, ...opts });

describe("placePlanItems", () => {
  it("puts an active item with no stall and no report in the plan", () => {
    const out = place([item(1, "PRE_TRANSITION_VISUAL_SCHEDULE")]);
    expect(out.inPlan.map((i) => i.id)).toEqual([1]);
    expect(out.needsReview).toEqual([]);
    expect(out.inPlan[0].reviewReason).toBeNull();
  });

  it("leaves out items that are no longer active", () => {
    const out = place([item(1, "A", { status: "archived" }), item(2, "B", { status: null })]);
    expect(out.inPlan.map((i) => i.id)).toEqual([2]);
    expect(out.needsReview).toEqual([]);
  });

  it("moves an item the BLM marks stalled to review", () => {
    const out = place([item(1, "A")], { feedbackByIntervention: { A: { status: "stalled", reviewPrompt: "barriers" } } });
    expect(out.inPlan).toEqual([]);
    expect(out.needsReview.map((i) => [i.id, i.reviewReason])).toEqual([[1, "stalled"]]);
  });

  it.each(["did_not_help", "not_a_fit", "needs_support"] as const)("moves an item whose latest report is %s to review", (r) => {
    const out = place([item(1, "A")], { reports: [report("A", r, "2026-11-20T10:00:00.000Z")] });
    expect(out.needsReview.map((i) => [i.id, i.reviewReason, i.latestReport?.report])).toEqual([[1, "reported", r]]);
    expect(out.inPlan).toEqual([]);
  });

  it.each(["tried", "helped"] as const)("keeps an item reported %s in the plan, showing the report", (r) => {
    const out = place([item(1, "A")], { reports: [report("A", r, "2026-11-20T10:00:00.000Z")] });
    expect(out.inPlan.map((i) => i.latestReport?.report)).toEqual([r]);
    expect(out.needsReview).toEqual([]);
  });

  it("uses the latest report by time, whatever the order they arrive in", () => {
    const reports = [report("A", "helped", "2026-11-21T10:00:00.000Z"), report("A", "not_a_fit", "2026-11-19T10:00:00.000Z")];
    expect(place([item(1, "A")], { reports }).inPlan.map((i) => i.latestReport?.report)).toEqual(["helped"]);
    const reversed = [report("A", "helped", "2026-11-19T10:00:00.000Z"), report("A", "not_a_fit", "2026-11-21T10:00:00.000Z")];
    expect(place([item(1, "A")], { reports: reversed }).needsReview.map((i) => i.latestReport?.report)).toEqual(["not_a_fit"]);
  });

  it("does not apply one idea's report to another idea", () => {
    const out = place([item(1, "A"), item(2, "B")], { reports: [report("B", "not_a_fit", "2026-11-20T10:00:00.000Z")] });
    expect(out.inPlan.map((i) => i.id)).toEqual([1]);
    expect(out.needsReview.map((i) => i.id)).toEqual([2]);
  });

  it("keeps a goal the caregiver wrote (no idea) in the plan, with no report", () => {
    const out = place([item(1, null)]);
    expect(out.inPlan.map((i) => [i.id, i.interventionId, i.latestReport])).toEqual([[1, null, null]]);
  });

  it("carries the last completion and the review date as ISO strings", () => {
    const out = place([item(1, "A", { reviewDate: new Date("2026-12-01T00:00:00.000Z") })], {
      lastCompletedByIntervention: { A: "2026-11-20T09:00:00.000Z" },
    });
    expect(out.inPlan[0]).toMatchObject({ reviewDate: "2026-12-01T00:00:00.000Z", lastCompletedAt: "2026-11-20T09:00:00.000Z" });
  });
});

describe("newIdeas", () => {
  const recs = [{ interventionId: "A" }, { interventionId: "B" }, { interventionId: "C" }];

  it("drops ideas already in the active plan, so each idea appears once on the page", () => {
    expect(newIdeas(recs, [item(1, "B")]).map((r) => r.interventionId)).toEqual(["A", "C"]);
  });

  it("keeps an idea whose plan item is no longer active", () => {
    expect(newIdeas(recs, [item(1, "B", { status: "archived" })]).map((r) => r.interventionId)).toEqual(["A", "B", "C"]);
  });
});

describe("complexityMismatch", () => {
  it("is null without an assessment or a profile, or when they agree", () => {
    expect(complexityMismatch(null, { complexityLevel: 2 })).toBeNull();
    expect(complexityMismatch({ recommendedComplexity: 2 }, undefined)).toBeNull();
    expect(complexityMismatch({ recommendedComplexity: 2 }, { complexityLevel: 2 })).toBeNull();
  });

  it("names both values when they differ", () => {
    expect(complexityMismatch({ recommendedComplexity: 3 }, { complexityLevel: 2 })).toEqual({ recommended: 3, applied: 2 });
  });
});

describe("nextEmptyMessage", () => {
  it("says when everything suggested is already in the plan", () => {
    expect(nextEmptyMessage({ awaitingClinicalReview: false, hasPatterns: true, allInPlan: true })).toMatch(/already in your plan/);
  });

  it("keeps the clinical-review and not-enough-observations messages, in that priority", () => {
    expect(nextEmptyMessage({ awaitingClinicalReview: true, hasPatterns: true, allInPlan: true })).toMatch(/clinical team has reviewed/);
    expect(nextEmptyMessage({ awaitingClinicalReview: false, hasPatterns: false, allInPlan: false })).toMatch(/Not enough observations yet/);
    expect(nextEmptyMessage({ awaitingClinicalReview: false, hasPatterns: true, allInPlan: false })).toMatch(/nothing new to suggest/);
  });
});
