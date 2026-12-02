import { describe, expect, it } from "vitest";
import {
  authoritativeScoresFromSubmit,
  IncompleteAssessmentError,
  computeRecommendedComplexity,
  computeSupportLevel,
  domainScoresFromAnswers,
} from "./deterministicScoring";
import { FIXED_FORM_ITEMS, FIXED_FORM_ITEM_COUNT, questionsForDomain } from "./fixedForm";

describe("deterministicScoring goldens", () => {
  it("pins support tiers to historical cutpoints", () => {
    expect(computeSupportLevel({ communication: 1, social: 1, adaptive: 1, play: 1 })).toBe(3);
    expect(computeSupportLevel({ communication: 2, social: 2, adaptive: 2, play: 2 })).toBe(2);
    expect(computeSupportLevel({ communication: 3, social: 3, adaptive: 3, play: 3 })).toBe(1);
    expect(
      computeSupportLevel({
        communication: 1,
        social: 2,
        adaptive: 1,
        play: 2,
        physical: 2,
        advanced: 1,
      }),
    ).toBe(3);
  });

  it("pins complexity mapping", () => {
    expect(computeRecommendedComplexity(3)).toBe(1);
    expect(computeRecommendedComplexity(2)).toBe(2);
    expect(computeRecommendedComplexity(1)).toBe(3);
  });

  it("domainScoresFromAnswers averages per domain", () => {
    const answers: Record<string, number> = {};
    for (let i = 0; i < 12; i++) answers[`communication-${i}`] = 3;
    for (let i = 0; i < 12; i++) answers[`social-${i}`] = 1;
    const scores = domainScoresFromAnswers(answers);
    expect(scores.communication).toBe(3);
    expect(scores.social).toBe(1);
  });

  it("authoritativeScoresFromSubmit refuses a submission with no item responses: client domain scores are never authoritative", () => {
    const domainScores = { communication: 1, social: 1, adaptive: 1, play: 1, physical: 1, advanced: 1 };
    expect(() => authoritativeScoresFromSubmit({ domainScores })).toThrow(IncompleteAssessmentError);
    expect(() => authoritativeScoresFromSubmit({ domainScores, itemResponses: [] })).toThrow(IncompleteAssessmentError);
    // Responses that are not valid items count as none.
    expect(() =>
      authoritativeScoresFromSubmit({ domainScores, itemResponses: [{ itemCode: "communication.99", response: 2 }] }),
    ).toThrow(IncompleteAssessmentError);
  });

  it("a domain the caregiver did not answer is not assessed: it keeps no client score and does not pull the level toward more support", () => {
    const itemResponses = Array.from({ length: 12 }, (_, i) => ({ itemCode: `communication.${String(i + 1).padStart(2, "0")}`, response: 3 }));
    const result = authoritativeScoresFromSubmit({
      domainScores: { communication: 1, social: 1, adaptive: 1, play: 1 },
      itemResponses,
    });
    expect(result.domainScores.communication).toBe(3);
    expect([result.domainScores.social, result.domainScores.adaptive, result.domainScores.play]).toEqual([0, 0, 0]);
    expect(result.supportLevel).toBe(1);
  });

  it("computeSupportLevel averages only assessed domains (1-3); 0 means not assessed", () => {
    expect(computeSupportLevel({ communication: 3, social: 0, adaptive: 0, play: 0 })).toBe(1);
    expect(computeSupportLevel({ communication: 0, social: 0, adaptive: 0, play: 0 })).toBe(2);
  });

  it("authoritativeScoresFromSubmit prefers itemResponses over forged domain scores", () => {
    const itemResponses = ["communication", "social", "adaptive", "play", "physical", "advanced"].flatMap(
      (domain) =>
        Array.from({ length: 12 }, (_, i) => ({
          itemCode: `${domain}.${String(i + 1).padStart(2, "0")}`,
          response: 1,
        })),
    );
    const result = authoritativeScoresFromSubmit({
      domainScores: {
        communication: 3,
        social: 3,
        adaptive: 3,
        play: 3,
        physical: 3,
        advanced: 3,
      },
      itemResponses,
    });
    expect(result.supportLevel).toBe(3);
    expect(result.recommendedComplexity).toBe(1);
    expect(result.domainScores.communication).toBe(1);
  });
});

describe("fixedForm catalog", () => {
  it("has exactly 72 items and 12 per domain", () => {
    expect(FIXED_FORM_ITEMS).toHaveLength(FIXED_FORM_ITEM_COUNT);
    expect(questionsForDomain("communication")).toHaveLength(12);
    expect(FIXED_FORM_ITEMS[0]?.itemCode).toBe("communication.01");
    expect(FIXED_FORM_ITEMS[71]?.itemCode).toBe("advanced.12");
  });
});
