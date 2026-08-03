import { describe, expect, it } from "vitest";
import {
  nextTargetLevel,
  projectGameState,
  rollupDomainIndependentLevel,
  rollupDomainSupportedLevel,
} from "./project";

describe("project / rollup", () => {
  it("rollups use min and reject empty", () => {
    expect(rollupDomainIndependentLevel([3, 1, 4])).toBe(1);
    expect(rollupDomainIndependentLevel([4, 2, 5])).toBe(2);
    expect(rollupDomainSupportedLevel([5, 3, 4])).toBe(3);
    expect(() => rollupDomainIndependentLevel([])).toThrow();
    expect(() => rollupDomainSupportedLevel([])).toThrow();
  });

  it("nextTargetLevel grows by one within supported", () => {
    expect(nextTargetLevel(2, 4)).toBe(3);
    expect(nextTargetLevel(2, 2)).toBe(2);
    expect(nextTargetLevel(5, 5)).toBe(5);
  });

  it("projectGameState clamps supported and uses base stars only", () => {
    const projection = projectGameState({
      domainId: "communication",
      independentLevel: 3,
      supportedLevel: 1,
      currentPromptLevel: "VISUAL",
    });
    expect(projection.rank).toBe("Problem Solver");
    expect(projection.rankLevel).toBe(3);
    expect(projection.maxPotentialRank).toBe(3);
    expect(projection.meta.clampedSupported).toBe(true);
    expect(projection.starsEligible).toBe(4);
    expect(projection.helpEnergyPercent).toBe(80);
  });

  it("maps independent level 2 to Builder without clamp", () => {
    const projection = projectGameState({
      domainId: "social",
      independentLevel: 2,
      supportedLevel: 4,
      currentPromptLevel: "INDEPENDENT",
    });
    expect(projection.rank).toBe("Builder");
    expect(projection.meta.clampedSupported).toBe(false);
    expect(projection.starsEligible).toBe(5);
  });
});
