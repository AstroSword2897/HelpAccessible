import { describe, expect, it } from "vitest";
import { evaluateInterventionRecommendations } from "./interventionRules";
import type { DetectedPattern } from "./patternTaxonomy";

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

describe("evaluateInterventionRecommendations blockedWhenPatterns", () => {
  it("ranks low-risk visual and communication supports for one observed situation", () => {
    const { recommendations } = evaluateInterventionRecommendations({
      patterns: [
        pattern("SINGLE_EVENT_SITUATIONAL_SUPPORT", {
          severity: "info",
          confidence: 0.5,
          evidence: {
            windowDays: 28,
            count: 1,
            observationScope: "single_event",
            supportsFunctionInference: false,
          },
        }),
      ],
      context: { now: NOW },
    });

    expect(recommendations.map((recommendation) => recommendation.interventionId)).toEqual([
      "PRE_TRANSITION_VISUAL_SCHEDULE",
      "PRACTICE_COMMUNICATION_PHRASES",
    ]);
  });

  it("suppresses START_SHORT_LEARN_LESSON when SEVERITY_RISING is co-active", () => {
    const { recommendations, suppressed } = evaluateInterventionRecommendations({
      patterns: [pattern("HIGH_PROMPT_DEPENDENCY"), pattern("SEVERITY_RISING", { severity: "action" })],
      context: { now: NOW },
    });

    expect(recommendations.some((r) => r.interventionId === "START_SHORT_LEARN_LESSON")).toBe(false);
    expect(
      suppressed.some(
        (s) =>
          s.interventionId === "START_SHORT_LEARN_LESSON" && s.reason === "blocked_by_pattern",
      ),
    ).toBe(true);
  });

  it("allows START_SHORT_LEARN_LESSON when SEVERITY_RISING is absent", () => {
    const { recommendations, suppressed } = evaluateInterventionRecommendations({
      patterns: [pattern("HIGH_PROMPT_DEPENDENCY")],
      context: { now: NOW },
    });

    expect(recommendations.some((r) => r.interventionId === "START_SHORT_LEARN_LESSON")).toBe(true);
    expect(
      suppressed.some(
        (s) => s.interventionId === "START_SHORT_LEARN_LESSON" && s.reason === "blocked_by_pattern",
      ),
    ).toBe(false);
  });
});

describe("evaluateInterventionRecommendations contraindications", () => {
  it("suppresses REDUCE_TABLET_COMPLEXITY when START_SHORT_LEARN_LESSON is already selected", () => {
    // HIGH_PROMPT_DEPENDENCY maps START_SHORT (base 85, contraindicates REDUCE) and REDUCE (base 95).
    // Lower effectivePriority wins, so START_SHORT is selected first and REDUCE is contraindicated.
    const { recommendations, suppressed } = evaluateInterventionRecommendations({
      patterns: [pattern("HIGH_PROMPT_DEPENDENCY")],
      context: { now: NOW },
    });

    expect(recommendations.some((r) => r.interventionId === "START_SHORT_LEARN_LESSON")).toBe(true);
    expect(recommendations.some((r) => r.interventionId === "REDUCE_TABLET_COMPLEXITY")).toBe(false);
    expect(
      suppressed.some(
        (s) => s.interventionId === "REDUCE_TABLET_COMPLEXITY" && s.reason === "contraindication",
      ),
    ).toBe(true);
  });

  it("selects REDUCE_TABLET_COMPLEXITY from SEVERITY_RISING (lists START_SHORT as contraindication)", () => {
    const { recommendations } = evaluateInterventionRecommendations({
      patterns: [pattern("SEVERITY_RISING", { severity: "action" })],
      context: { now: NOW },
    });
    expect(recommendations.some((r) => r.interventionId === "REDUCE_TABLET_COMPLEXITY")).toBe(true);
    expect(recommendations.some((r) => r.interventionId === "START_SHORT_LEARN_LESSON")).toBe(false);
  });
});

describe("evaluateInterventionRecommendations maxRecommendations", () => {
  it("limits returned recommendations to maxRecommendations", () => {
    const { recommendations } = evaluateInterventionRecommendations({
      patterns: [
        pattern("SEVERITY_RISING", { severity: "action" }),
        pattern("LOW_RECOVERY_RATE"),
        pattern("HIGH_CONTEXT_TAG_LOAD"),
        pattern("A_B_HIGH_CORRELATION_ESCALATING", { severity: "action" }),
      ],
      context: { now: NOW },
      maxRecommendations: 2,
    });
    expect(recommendations).toHaveLength(2);
    expect(recommendations[0]?.rank).toBe(1);
    expect(recommendations[1]?.rank).toBe(2);
  });

  it("defaults to at most 6 recommendations", () => {
    const { recommendations } = evaluateInterventionRecommendations({
      patterns: [
        pattern("SEVERITY_RISING", { severity: "action" }),
        pattern("LOW_RECOVERY_RATE"),
        pattern("HIGH_CONTEXT_TAG_LOAD"),
        pattern("A_B_HIGH_CORRELATION_ESCALATING", { severity: "action" }),
        pattern("ENGAGEMENT_GAP"),
        pattern("REGULATION_REQUESTS_FREQUENT"),
      ],
      context: { now: NOW },
    });
    expect(recommendations.length).toBeLessThanOrEqual(6);
  });
});

describe("evaluateInterventionRecommendations dedup merge", () => {
  it("merges duplicate intervention candidates keeping min priority and union of patterns", () => {
    // ENABLE_REGULATION_MODE from SEVERITY_RISING (base 50) and LOW_RECOVERY_RATE (base 65)
    const { recommendations, trace } = evaluateInterventionRecommendations({
      patterns: [
        pattern("SEVERITY_RISING", { severity: "action", confidence: 0.9 }),
        pattern("LOW_RECOVERY_RATE", { severity: "watch", confidence: 0.7 }),
      ],
      context: { now: NOW },
    });

    const regulation = recommendations.find((r) => r.interventionId === "ENABLE_REGULATION_MODE");
    expect(regulation).toBeDefined();
    expect(regulation!.triggeredByPatterns.sort()).toEqual(
      ["LOW_RECOVERY_RATE", "SEVERITY_RISING"].sort(),
    );
    expect(regulation!.trace.length).toBeGreaterThanOrEqual(2);

    const priorities = trace
      .filter((t) => t.interventionId === "ENABLE_REGULATION_MODE")
      .map((t) => {
        const m = t.message.match(/priority (\d+)/);
        return m ? Number(m[1]) : NaN;
      })
      .filter((n) => Number.isFinite(n));
    expect(priorities.length).toBeGreaterThanOrEqual(2);
    expect(regulation!.effectivePriority).toBe(Math.min(...priorities));
  });

  it("merges LOG_ABC_WITH_CONTEXT_TAGS from severity and context-tag patterns", () => {
    const { recommendations } = evaluateInterventionRecommendations({
      patterns: [
        pattern("SEVERITY_RISING", { severity: "watch" }),
        pattern("HIGH_CONTEXT_TAG_LOAD", { severity: "watch" }),
      ],
      context: { now: NOW },
    });
    const logAbc = recommendations.find((r) => r.interventionId === "LOG_ABC_WITH_CONTEXT_TAGS");
    expect(logAbc).toBeDefined();
    expect(logAbc!.triggeredByPatterns.sort()).toEqual(
      ["HIGH_CONTEXT_TAG_LOAD", "SEVERITY_RISING"].sort(),
    );
  });
});

describe("evaluateInterventionRecommendations cooldown", () => {
  it("suppresses interventions still within cooldown", () => {
    const { recommendations, suppressed } = evaluateInterventionRecommendations({
      patterns: [pattern("INTERACTION_DATA_GAP")],
      context: {
        now: NOW,
        lastCompletedAtByIntervention: {
          PRACTICE_COMMUNICATION_PHRASES: new Date(NOW.getTime() - 2 * 60 * 60 * 1000).toISOString(),
        },
      },
    });
    expect(recommendations).toEqual([]);
    expect(suppressed).toEqual([]);
  });
});
