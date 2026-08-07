import { describe, expect, it } from "vitest";
import { learnerFacingRankLevel, mergeHighWater } from "./highWater";
import { detectRankUp } from "./rankUpDetector";

describe("highWater / rankUp", () => {
  it("learner facing rank never regresses", () => {
    expect(learnerFacingRankLevel(2, 4)).toBe(4);
    expect(learnerFacingRankLevel(3, 2)).toBe(3);
    expect(mergeHighWater(3, 2)).toBe(3);
    expect(mergeHighWater(2, 4)).toBe(4);
  });

  it("detectRankUp only on high-water increase", () => {
    expect(
      detectRankUp({
        domainId: "communication",
        previousHighWater: 2,
        nextIndependent: 2,
      }),
    ).toBeNull();

    const event = detectRankUp({
      domainId: "communication",
      subdomainId: "comm_request",
      previousHighWater: 2,
      nextIndependent: 3,
      finalHelp: "INDEPENDENT",
      didFade: false,
    });
    expect(event).toMatchObject({
      fromLevel: 2,
      toLevel: 3,
      starsToAward: 30,
    });
  });
});
