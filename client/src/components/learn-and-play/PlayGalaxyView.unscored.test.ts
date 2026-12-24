import { describe, expect, it } from "vitest";
import { buildGalaxyDomains } from "./PlayGalaxyView";

// Skill check v2: an unscored area is null. It must fall back to the profile complexity, not clamp to level 1.
describe("buildGalaxyDomains with unscored areas", () => {
  it("uses the profile complexity for a null area", () => {
    const domains = buildGalaxyDomains({
      childId: 0,
      domainScores: { communication: null, social: 3, adaptive: null, play: null },
      profileComplexity: 3,
    });
    const communication = domains.find((d) => d.domainId === "communication")!;
    const social = domains.find((d) => d.domainId === "social")!;
    expect(communication.rankLevel).toBe(social.rankLevel);
    expect(communication.rankLevel).toBe(3);
  });
});
