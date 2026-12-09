import { describe, expect, it } from "vitest";
import { FIXED_FORM_ITEMS } from "./assessment/fixedForm";
import {
  completeAssessmentItemResponsesSchema,
  submitSkillAssessmentInputSchema,
  threePlProbability,
} from "./assessmentSchema";

describe("threePlProbability", () => {
  it("returns c + (1-c)/2 at difficulty when theta equals b", () => {
    const p = threePlProbability(0, 1.2, 0, 0.2);
    expect(p).toBeCloseTo(0.6, 5);
  });

  it("approaches 1 for high theta", () => {
    const p = threePlProbability(5, 1.5, 0, 0.15);
    expect(p).toBeGreaterThan(0.99);
  });
});
describe("skill assessment submission validation", () => {
  const completeResponses = FIXED_FORM_ITEMS.map((item) => ({
    itemCode: item.itemCode,
    response: 2,
  }));

  it("accepts the complete fixed form exactly once", () => {
    expect(completeAssessmentItemResponsesSchema.safeParse(completeResponses).success).toBe(true);
  });

  it("rejects a partial item-level submission", () => {
    const result = completeAssessmentItemResponsesSchema.safeParse(completeResponses.slice(0, -1));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.message.includes("advanced.12"))).toBe(true);
    }
  });

  it("rejects duplicate and unknown item codes", () => {
    const duplicate = completeResponses.map((response) => ({ ...response }));
    duplicate[1] = { itemCode: duplicate[0].itemCode, response: 3 };
    expect(completeAssessmentItemResponsesSchema.safeParse(duplicate).success).toBe(false);

    const unknown = completeResponses.map((response) => ({ ...response }));
    unknown[0] = { itemCode: "invented.01", response: 1 };
    expect(completeAssessmentItemResponsesSchema.safeParse(unknown).success).toBe(false);
  });

  it("rejects an aggregate-only payload because missing answers cannot be validated", () => {
    const result = submitSkillAssessmentInputSchema.safeParse({
      childId: 1,
      domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
      supportLevel: 2,
      recommendedComplexity: 2,
    });
    expect(result.success).toBe(false);
  });
});
