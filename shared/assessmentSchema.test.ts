import { describe, expect, it } from "vitest";
import { FIXED_FORM_ITEMS } from "./assessment/fixedForm";
import {
  answeredAssessmentItemResponsesSchema,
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
describe("skill assessment submission validation (v2 merged with #317, docs/assessment/SKILL_CHECK_V2.md)", () => {
  const completeResponses = FIXED_FORM_ITEMS.map((item) => ({
    itemCode: item.itemCode,
    response: 2,
  }));

  it("accepts the complete fixed form", () => {
    expect(answeredAssessmentItemResponsesSchema.safeParse(completeResponses).success).toBe(true);
  });

  it("accepts a partial submission: age-skipped and 'Not sure' items are left out", () => {
    const partial = completeResponses.filter((_, index) => index % 3 !== 0);
    expect(answeredAssessmentItemResponsesSchema.safeParse(partial).success).toBe(true);
    expect(answeredAssessmentItemResponsesSchema.safeParse(completeResponses.slice(0, 1)).success).toBe(true);
  });

  it("rejects an empty submission", () => {
    expect(answeredAssessmentItemResponsesSchema.safeParse([]).success).toBe(false);
  });

  it("rejects a repeated item code, naming it", () => {
    const duplicate = completeResponses.slice(0, 5).map((response) => ({ ...response }));
    duplicate[1] = { itemCode: duplicate[0].itemCode, response: 3 };
    const result = answeredAssessmentItemResponsesSchema.safeParse(duplicate);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.message)).toContain(
        `Duplicate assessment item code: ${duplicate[0].itemCode}`,
      );
    }
  });

  it("rejects an unknown item code, naming it", () => {
    const unknown = completeResponses.slice(0, 5).map((response) => ({ ...response }));
    unknown[0] = { itemCode: "invented.01", response: 1 };
    const result = answeredAssessmentItemResponsesSchema.safeParse(unknown);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.message)).toContain("Unknown assessment item code: invented.01");
    }
  });

  it("rejects an aggregate-only payload because the scores must come from item answers", () => {
    const result = submitSkillAssessmentInputSchema.safeParse({
      childId: 1,
      domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
      supportLevel: 2,
      recommendedComplexity: 2,
    });
    expect(result.success).toBe(false);
  });

  it("accepts a partial submission with per-area notes through the full submit schema", () => {
    const result = submitSkillAssessmentInputSchema.safeParse({
      childId: 1,
      domainScores: { communication: 2, social: null, adaptive: 2, play: 2 },
      supportLevel: 2,
      recommendedComplexity: 2,
      itemResponses: completeResponses.slice(0, 20),
      freeResponseData: { "communication-performance": "Loves trains." },
    });
    expect(result.success).toBe(true);
  });
});
