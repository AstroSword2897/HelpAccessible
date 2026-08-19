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

describe("scorePatterns", () => {
  it("returns empty outcomeImpacts when applyOutcomeFeedback is false", () => {
    const { scored, outcomeImpacts } = scorePatterns(
      [pattern("SEVERITY_RISING", { confidence: 0.9 })],
      {
        recommendationCountsSince28d: { ENABLE_REGULATION_MODE: 5 },
        completionCountsSince28d: {},
        lastCompletedAtByIntervention: {
          ENABLE_REGULATION_MODE: new Date(NOW.getTime() - 2 * 86400000).toISOString(),
        },
        now: NOW,
      },
      "legacy",
      false,
    );

    expect(outcomeImpacts).toEqual([]);
    expect(scored[0]?.engineConfidence).toBe(0.9);
  });

  it("emits completion_boost when a completion falls within 7d", () => {
    const { scored, outcomeImpacts } = scorePatterns(
      [pattern("SEVERITY_RISING", { confidence: 0.8 })],
      {
        lastCompletedAtByIntervention: {
          ENABLE_REGULATION_MODE: new Date(NOW.getTime() - 3 * 86400000).toISOString(),
        },
        now: NOW,
      },
      "legacy",
      true,
    );

    expect(outcomeImpacts.map((i) => i.kind)).toContain("completion_boost");
    expect(scored[0]?.engineConfidence).toBeCloseTo(0.85, 10);
  });

  it("applies boost then neglect_cap when both conditions apply", () => {
    const { scored, outcomeImpacts } = scorePatterns(
      [pattern("SEVERITY_RISING", { confidence: 0.58 })],
      {
        recommendationCountsSince28d: { ENABLE_REGULATION_MODE: 3 },
        completionCountsSince28d: {},
        lastCompletedAtByIntervention: {
          ENABLE_REGULATION_MODE: new Date(NOW.getTime() - 1 * 86400000).toISOString(),
        },
        now: NOW,
      },
      "legacy",
      true,
    );

    expect(outcomeImpacts.map((i) => i.kind)).toEqual(["completion_boost", "neglect_cap"]);
    expect(scored[0]?.engineConfidence).toBe(0.6);
  });

  it("applies neglect_cap without boost when recommended ≥3× with 0 completions", () => {
    const { scored, outcomeImpacts } = scorePatterns(
      [pattern("INTERACTION_DATA_GAP", { confidence: 0.9 })],
      {
        recommendationCountsSince28d: { START_SHORT_LEARN_LESSON: 3 },
        completionCountsSince28d: {},
        now: NOW,
      },
      "legacy",
      true,
    );

    expect(outcomeImpacts).toHaveLength(1);
    expect(outcomeImpacts[0]?.kind).toBe("neglect_cap");
    expect(scored[0]?.engineConfidence).toBe(0.6);
  });
});
