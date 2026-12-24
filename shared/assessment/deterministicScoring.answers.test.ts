// Investigation 2026-12-22 (docs/audit/ASSESSMENT_AND_IDEAS_INVESTIGATION_2026-12-22.md): a domain score is the rounded
// average of its 12 answers, so mixed answers land on 2. These pin today's rules; no threshold is changed here.
import { describe, expect, it } from "vitest";
import { ASSESSMENT_DOMAIN_KEYS, itemCodeForAnswerKey, type AssessmentFixedDomainKey } from "./fixedForm";
import {
  authoritativeScoresFromSubmit,
  computeRecommendedComplexity,
  computeSupportLevel,
  domainScoresFromAnswers,
  type DomainAnswerMap,
} from "./deterministicScoring";
import type { AssessmentDomainScores } from "@shared/schema";

const domainAnswers = (domain: AssessmentFixedDomainKey, values: readonly number[]): DomainAnswerMap =>
  Object.fromEntries(values.map((v, i) => [`${domain}-${i}`, v]));
const repeat = (v: number, n: number) => Array.from({ length: n }, () => v);
const itemResponsesFor = (answers: DomainAnswerMap) =>
  Object.entries(answers).map(([key, response]) => {
    const [domain, idx] = key.split("-") as [AssessmentFixedDomainKey, string];
    return { itemCode: itemCodeForAnswerKey(domain, Number(idx)), response };
  });

/** The six patterns the page test also walks through, one per domain. */
const PATTERNS: Record<AssessmentFixedDomainKey, { values: number[]; expected: number }> = {
  communication: { values: repeat(1, 12), expected: 1 },
  social: { values: repeat(2, 12), expected: 2 },
  adaptive: { values: repeat(3, 12), expected: 3 },
  play: { values: [1, 3, 1, 3, 1, 3, 1, 3, 1, 3, 1, 3], expected: 2 }, // average 2.00
  physical: { values: [...repeat(3, 9), ...repeat(1, 3)], expected: 3 }, // average 2.50, rounds up
  advanced: { values: [...repeat(1, 7), ...repeat(2, 5)], expected: 1 }, // average 1.42
};
const allAnswers: DomainAnswerMap = Object.assign(
  {},
  ...ASSESSMENT_DOMAIN_KEYS.map((d) => domainAnswers(d, PATTERNS[d].values)),
);

describe("domain scores from answers (investigation 2026-12-22)", () => {
  it.each(ASSESSMENT_DOMAIN_KEYS)("%s gets the score its answers average to", (domain) => {
    const scores = domainScoresFromAnswers(domainAnswers(domain, PATTERNS[domain].values));
    expect(scores[domain]).toBe(PATTERNS[domain].expected);
  });

  it("everyday mixed answers land on 2: 5 × Often + 7 × Sometimes averages 2.42", () => {
    const scores = domainScoresFromAnswers(domainAnswers("social", [...repeat(3, 5), ...repeat(2, 7)]));
    expect(scores.social).toBe(2);
  });

  it("rounds exactly 1.5 up to 2 and exactly 2.5 up to 3 (today's boundaries, pinned)", () => {
    expect(domainScoresFromAnswers(domainAnswers("play", [...repeat(1, 6), ...repeat(2, 6)])).play).toBe(2);
    expect(domainScoresFromAnswers(domainAnswers("play", [...repeat(2, 6), ...repeat(3, 6)])).play).toBe(3);
  });

  it("ignores answers outside 1–3 and leaves an unanswered domain at 0", () => {
    const scores = domainScoresFromAnswers({ ...domainAnswers("communication", [0, 4, 3, 3]), "social-0": Number.NaN });
    expect(scores.communication).toBe(3);
    expect(scores.social).toBe(0);
  });
});

describe("the server's scores equal the page's (authoritativeScoresFromSubmit)", () => {
  it("recomputes the same domain scores, support level and complexity from the 72 item answers", () => {
    const pageScores = domainScoresFromAnswers(allAnswers);
    const server = authoritativeScoresFromSubmit({ domainScores: pageScores, itemResponses: itemResponsesFor(allAnswers) });
    expect(server.domainScores).toEqual(pageScores);
    expect(server.supportLevel).toBe(computeSupportLevel(pageScores));
    expect(server.recommendedComplexity).toBe(computeRecommendedComplexity(server.supportLevel));
  });

  it("replaces forged domain scores with the scores of the item answers", () => {
    const forged = Object.fromEntries(ASSESSMENT_DOMAIN_KEYS.map((d) => [d, 3])) as AssessmentDomainScores;
    const server = authoritativeScoresFromSubmit({ domainScores: forged, itemResponses: itemResponsesFor(allAnswers) });
    for (const d of ASSESSMENT_DOMAIN_KEYS) expect(server.domainScores[d]).toBe(PATTERNS[d].expected);
  });
});

describe("support level from domain scores (rounded twice)", () => {
  it("six domains of 2 always give support 2 and complexity 2 (the saved :3000 result)", () => {
    const twos = Object.fromEntries(ASSESSMENT_DOMAIN_KEYS.map((d) => [d, 2])) as AssessmentDomainScores;
    expect(computeSupportLevel(twos)).toBe(2);
    expect(computeRecommendedComplexity(computeSupportLevel(twos))).toBe(2);
  });

  it("works from the rounded domain scores, not the raw answer average", () => {
    // Every domain is half Rarely, half Sometimes: each averages 1.5 and rounds to 2, so support is 2.
    // The raw average of all 72 answers is 1.5, which on its own would be support 3.
    const answers: DomainAnswerMap = Object.assign(
      {},
      ...ASSESSMENT_DOMAIN_KEYS.map((d) => domainAnswers(d, [...repeat(1, 6), ...repeat(2, 6)])),
    );
    const scores = domainScoresFromAnswers(answers);
    for (const d of ASSESSMENT_DOMAIN_KEYS) expect(scores[d]).toBe(2);
    expect(computeSupportLevel(scores)).toBe(2);
    const rawAverage = Object.values(answers).reduce((a, b) => a + b, 0) / Object.values(answers).length;
    expect(rawAverage).toBe(1.5);
  });

  it("an average domain score of exactly 1.5 is support 3, and 2.5 is support 2 (today's cutpoints, pinned)", () => {
    const [a, b, c, d, e, f] = ASSESSMENT_DOMAIN_KEYS;
    expect(computeSupportLevel({ [a]: 1, [b]: 1, [c]: 1, [d]: 2, [e]: 2, [f]: 2 } as AssessmentDomainScores)).toBe(3);
    expect(computeSupportLevel({ [a]: 2, [b]: 2, [c]: 2, [d]: 3, [e]: 3, [f]: 3 } as AssessmentDomainScores)).toBe(2);
  });
});
