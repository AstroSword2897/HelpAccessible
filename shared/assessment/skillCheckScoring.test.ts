/**
 * Skill check v2 scoring (docs/assessment/SKILL_CHECK_V2.md "Scoring").
 */
import { describe, expect, it } from "vitest";
import { ageInMonths } from "./age";
import {
  NotEnoughAnswersError,
  authoritativeScoresFromSubmit,
  computeSupportLevel,
  isItemAskedAtAge,
  minScoredAnswers,
  scoreSkillCheck,
  scoredDomainScores,
} from "./deterministicScoring";
import { ASSESSMENT_DOMAIN_KEYS, FIXED_FORM_ITEMS, itemsForDomain } from "./fixedForm";

type Resp = { itemCode: string; response: number };

function answerDomain(domain: (typeof ASSESSMENT_DOMAIN_KEYS)[number], response: number, count = 12): Resp[] {
  return itemsForDomain(domain)
    .slice(0, count)
    .map((i) => ({ itemCode: i.itemCode, response }));
}

describe("ageInMonths", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  it("counts whole months", () => {
    expect(ageInMonths("2024-12-08", now)).toBe(24);
    expect(ageInMonths("2024-12-09", now)).toBe(23);
    expect(ageInMonths(new Date("2021-06-01T00:00:00Z"), now)).toBe(66);
  });
  it("is null when unknown, invalid, in the future or implausibly old", () => {
    expect(ageInMonths(null, now)).toBeNull();
    expect(ageInMonths(undefined, now)).toBeNull();
    expect(ageInMonths("not a date", now)).toBeNull();
    expect(ageInMonths("2027-01-01", now)).toBeNull();
    expect(ageInMonths("1950-01-01", now)).toBeNull();
  });
});

describe("which questions are asked", () => {
  it("skips a question below its anchor age and asks everything when age is unknown", () => {
    const item = FIXED_FORM_ITEMS.find((i) => i.itemCode === "communication.12")!;
    expect(item.minAgeMonths).toBe(48);
    expect(isItemAskedAtAge(item, 47)).toBe(false);
    expect(isItemAskedAtAge(item, 48)).toBe(true);
    expect(isItemAskedAtAge(item, null)).toBe(true);
  });

  it("needs max(3, half the asked questions) scored answers", () => {
    expect(minScoredAnswers(12)).toBe(6);
    expect(minScoredAnswers(11)).toBe(6);
    expect(minScoredAnswers(5)).toBe(3);
    expect(minScoredAnswers(2)).toBe(3);
  });
});

describe("scoreSkillCheck", () => {
  it("scores an area from its answers and leaves an area without enough answers as null", () => {
    const result = scoreSkillCheck(
      [...answerDomain("communication", 3), ...answerDomain("social", 1, 5)],
      null,
    );
    expect(result.domainScores.communication).toBe(3);
    // 5 of 12 answered: below 6, so not scored. Never 0.
    expect(result.domainScores.social).toBeNull();
    expect(result.domainScores.adaptive).toBeNull();
    expect(result.domainScores.play).toBeNull();
    expect("physical" in result.domainScores).toBe(false);
    expect(result.scoredDomains).toEqual(["communication"]);
    // Only the scored area counts: all "On their own" → least support.
    expect(result.supportLevel).toBe(1);
    expect(result.recommendedComplexity).toBe(3);
  });

  it("uses the child's age to lower the number of answers an area needs", () => {
    // At 24 months only some social questions are asked; answering all of those scores the area.
    const asked = itemsForDomain("social").filter((i) => isItemAskedAtAge(i, 24));
    expect(asked.length).toBeLessThan(12);
    const responses = asked.map((i) => ({ itemCode: i.itemCode, response: 2 }));
    expect(scoreSkillCheck(responses, 24).domainScores.social).toBe(2);
    // The same answers without an age are judged against all 12 questions.
    if (asked.length < 6) expect(scoreSkillCheck(responses, null).domainScores.social).toBeNull();
  });

  it("ignores unknown codes, duplicates beyond the first, and responses outside 1–3", () => {
    const responses: Resp[] = [
      ...answerDomain("play", 2, 6),
      { itemCode: "play.99", response: 3 },
      { itemCode: "bogus.01", response: 3 },
      { itemCode: "play.07", response: 0 },
      { itemCode: "play.08", response: 4 },
    ];
    const result = scoreSkillCheck(responses, null);
    expect(result.domainScores.play).toBe(2);
    expect(result.scoredDomains).toEqual(["play"]);
  });

  it("scores physical and advanced when answered", () => {
    const result = scoreSkillCheck([...answerDomain("physical", 1), ...answerDomain("advanced", 2)], null);
    expect(result.domainScores.physical).toBe(1);
    expect(result.domainScores.advanced).toBe(2);
    expect(result.scoredDomains).toEqual(["physical", "advanced"]);
  });
});

describe("computeSupportLevel ignores areas that were not scored", () => {
  it("does not count null or 0 as the lowest score", () => {
    expect(computeSupportLevel({ communication: 3, social: null, adaptive: null, play: null })).toBe(1);
    expect(computeSupportLevel({ communication: 3, social: 0, adaptive: 0, play: 0 })).toBe(1);
    expect(computeSupportLevel({ communication: null, social: null, adaptive: null, play: null })).toBe(2);
  });
});

describe("scoredDomainScores", () => {
  it("keeps only areas scored 1–3", () => {
    expect(
      scoredDomainScores({ communication: 2, social: null, adaptive: 0, play: 3, physical: undefined, advanced: 1 }),
    ).toEqual({ communication: 2, play: 3, advanced: 1 });
    expect(scoredDomainScores(undefined)).toEqual({});
  });
});

describe("authoritativeScoresFromSubmit (v2)", () => {
  it("scores from item answers only and ignores the client's domain scores", () => {
    const result = authoritativeScoresFromSubmit({
      domainScores: { communication: 1, social: 1, adaptive: 1, play: 1, physical: 1, advanced: 1 },
      itemResponses: answerDomain("adaptive", 3),
      ageMonths: null,
    });
    expect(result.domainScores).toEqual({ communication: null, social: null, adaptive: 3, play: null });
    expect(result.supportLevel).toBe(1);
  });

  it("refuses item answers that cannot score any area", () => {
    expect(() =>
      authoritativeScoresFromSubmit({
        domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
        itemResponses: answerDomain("communication", 2, 2),
        ageMonths: null,
      }),
    ).toThrow(NotEnoughAnswersError);
  });

  it("keeps the manual path: no item answers → given scores, support recomputed", () => {
    const result = authoritativeScoresFromSubmit({
      domainScores: { communication: 1, social: 1, adaptive: 1, play: 1 },
    });
    expect(result.domainScores).toEqual({ communication: 1, social: 1, adaptive: 1, play: 1 });
    expect(result.supportLevel).toBe(3);
  });
});
