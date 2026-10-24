import { describe, expect, it } from "vitest";
import { scorePatterns } from "./scorePatterns";
import type { DetectedPattern } from "../patternTaxonomy";

const NOW = new Date("2026-05-28T12:00:00.000Z");

function pattern(
  patternId: DetectedPattern["patternId"],
  overrides: Partial<DetectedPattern> = {},
): DetectedPattern {
  return {
    patternId,
    severity: "watch",
    confidence: 0.8,
    title: patternId,
    summary: patternId,
    evidence: { windowDays: 28, count: 3 },
    ...overrides,
  };
}

describe("scorePatterns (C-2 §3.1: confidence from observations only)", () => {
  const busy = {
    recommendationCountsSince28d: { ENABLE_REGULATION_MODE: 5 },
    completionCountsSince28d: {},
    lastCompletedAtByIntervention: {
      ENABLE_REGULATION_MODE: new Date(NOW.getTime() - 2 * 86400000).toISOString(),
    },
    now: NOW,
  };

  it("keeps each pattern's observed confidence whatever the caregiver applied or completed", () => {
    const { scored, outcomeImpacts } = scorePatterns([pattern("SEVERITY_RISING", { confidence: 0.9 })], busy, "legacy");
    expect(outcomeImpacts).toEqual([]);
    expect(scored[0]?.engineConfidence).toBe(0.9);
  });

  it("scores the same with and without engine context", () => {
    const patterns = [pattern("SEVERITY_RISING", { confidence: 0.7 }), pattern("LOW_RECOVERY_RATE", { confidence: 0.4 })];
    expect(scorePatterns(patterns, busy, "registry")).toEqual(scorePatterns(patterns, undefined, "registry"));
  });

  it("caps data-gap patterns at watch severity", () => {
    const { scored } = scorePatterns([pattern("ENGAGEMENT_GAP", { severity: "action" })]);
    expect(scored[0]?.severity).toBe("watch");
  });
});
