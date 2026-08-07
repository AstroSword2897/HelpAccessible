import { describe, expect, it } from "vitest";
import { buildGrowthEvent, buildRewardEvent, formatLevelLabel } from "./growthEvent";

describe("growthEvent", () => {
  it("formats levels as L#", () => {
    expect(formatLevelLabel(3)).toBe("L3");
  });

  it("builds independent success reward context", () => {
    const reward = buildRewardEvent({
      correct: true,
      helpLevel: "INDEPENDENT",
      didFade: false,
      starsAwarded: 3,
    });
    expect(reward.type).toBe("independent_success");
    expect(reward.stars).toBe(3);
    expect(reward.reasonLabel).toBe("Independent Choice");
  });

  it("includes capability update and achievement on level-up", () => {
    const growth = buildGrowthEvent({
      starsTotal: 150,
      starsAwarded: 30,
      correct: true,
      helpLevel: "INDEPENDENT",
      didFade: false,
      domainId: "communication",
      subdomainId: "comm_request",
      levelUp: {
        domainId: "communication",
        subdomainId: "comm_request",
        fromLevel: 3,
        toLevel: 4,
        starsToAward: 25,
      },
    });
    expect(growth.capabilityUpdate).toEqual({
      previousLevel: "L3",
      newLevel: "L4",
      unlockedAbility: "Tell Others What I Need",
      domainId: "communication",
    });
    expect(growth.achievement?.title).toBe("Rank Climber");
    expect(growth.rewardEvent.type).toBe("independent_success");
  });
});
