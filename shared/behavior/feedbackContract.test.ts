// ADR-019 (feedback contract): one vocabulary for recommendation lineage, intervention status, caregiver card states and
// caregiver outcome reports, with the owner-approved wording (2026-11-22).
import { describe, expect, it } from "vitest";
import {
  CAREGIVER_CARD_STATE_LABELS,
  CAREGIVER_OUTCOME_REPORT_LABELS,
  EMPTY_RECOMMENDATION_LINEAGE,
  FEEDBACK_OWNERS,
  RECOMMENDATION_LINEAGE_STATES,
  cardStateForStatus,
  caregiverCardStateSchema,
  caregiverOutcomeReportSchema,
  interventionFeedbackSchema,
  interventionFeedbackStatusSchema,
  recommendationLineageSchema,
} from "./feedbackContract";

describe("feedback contract (ADR-019)", () => {
  it("keeps the six recommendation lineage states distinct, in order", () => {
    expect(RECOMMENDATION_LINEAGE_STATES).toEqual(["generated", "displayed", "selected", "gate_allowed", "gate_refused", "applied"]);
  });

  it("has one intervention status vocabulary", () => {
    expect(interventionFeedbackStatusSchema.options).toEqual(["new", "in_plan", "practising", "stalled"]);
    expect(interventionFeedbackSchema.parse({ status: "in_plan", nextReviewAt: "2026-12-01" })).toEqual({ status: "in_plan", nextReviewAt: "2026-12-01" });
    expect(() => interventionFeedbackSchema.parse({ status: "going_well" })).toThrow();
  });

  it("maps each status to exactly one caregiver card state", () => {
    expect(cardStateForStatus("new")).toBe("suggested");
    expect(cardStateForStatus("in_plan")).toBe("in_plan");
    expect(cardStateForStatus("practising")).toBe("tried_recently");
    expect(cardStateForStatus("stalled")).toBe("needs_review");
  });

  it("uses the approved card labels and never claims a result", () => {
    expect(CAREGIVER_CARD_STATE_LABELS).toEqual({
      suggested: "Suggested",
      in_plan: "In your plan",
      tried_recently: "Tried recently",
      needs_review: "Needs review",
    });
    for (const state of caregiverCardStateSchema.options) expect(CAREGIVER_CARD_STATE_LABELS[state]).toBeTruthy();
    expect(Object.values(CAREGIVER_CARD_STATE_LABELS)).not.toContain("Going well");
  });

  it("uses the approved caregiver outcome reports", () => {
    expect(caregiverOutcomeReportSchema.options).toEqual(["tried", "helped", "did_not_help", "not_a_fit", "needs_support"]);
    expect(CAREGIVER_OUTCOME_REPORT_LABELS).toEqual({
      tried: "Tried it",
      helped: "Helped",
      did_not_help: "Didn't help",
      not_a_fit: "Not a fit",
      needs_support: "Needs support",
    });
  });

  it("gives caregiver behavioural recommendations exactly one owner: the BLM behind the safety gate", () => {
    expect(FEEDBACK_OWNERS.caregiverRecommendations).toBe("blm_behind_safety_gate");
    expect(FEEDBACK_OWNERS.learnerJourney).toBe("skill_progress_only");
  });
});

describe("EMPTY_RECOMMENDATION_LINEAGE", () => {
  // A snapshot written without lineage gets this one object, and the memory store shares it by reference. If a caller
  // could change it, every such snapshot would report that id as displayed or in the plan.
  const keys = Object.keys(recommendationLineageSchema.shape) as Array<keyof typeof EMPTY_RECOMMENDATION_LINEAGE>;

  it("has every lineage field, each empty", () => {
    expect(Object.keys(EMPTY_RECOMMENDATION_LINEAGE).sort()).toEqual([...keys].sort());
  });

  it.each(keys)("%s cannot be changed by a caller", (key) => {
    expect(() => EMPTY_RECOMMENDATION_LINEAGE[key].push("rec-1")).toThrow(TypeError);
    expect(EMPTY_RECOMMENDATION_LINEAGE[key]).toEqual([]);
  });

  it("no field can be replaced", () => {
    expect(Object.isFrozen(EMPTY_RECOMMENDATION_LINEAGE)).toBe(true);
    expect(() => {
      (EMPTY_RECOMMENDATION_LINEAGE as { inPlan: string[] }).inPlan = ["rec-1"];
    }).toThrow(TypeError);
  });
});
