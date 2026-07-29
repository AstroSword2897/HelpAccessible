import { describe, expect, it } from "vitest";
import {
  computeAdherence7d,
  computeFrequencyTrend,
  computeRegulationTrend,
  type BehaviorEventSlice,
} from "./outcomes";
import type { RankedIntervention } from "./interventionRules";
import { addDays } from "./primitives";

const NOW = new Date("2026-05-28T12:00:00.000Z");

function weekMidpoint(weeksAgo: number): Date {
  // Midpoint of the bucket that ends `weeksAgo` weeks before NOW (0 = most recent week)
  return addDays(NOW, -(weeksAgo * 7 + 3.5));
}

function abcAt(weeksAgo: number, severity: BehaviorEventSlice["severity"] = "medium"): BehaviorEventSlice {
  return { occurredAt: weekMidpoint(weeksAgo), severity };
}

function ranked(interventionId: RankedIntervention["interventionId"]): RankedIntervention {
  return {
    interventionId,
    rank: 1,
    effectivePriority: 100,
    title: interventionId,
    caregiverAction: "do it",
    href: "/dashboard",
    triggeredByPatterns: [],
    trace: [],
  };
}

describe("computeFrequencyTrend", () => {
  it("returns rising when weekly ABC counts increase", () => {
    const events = [
      ...Array.from({ length: 1 }, () => abcAt(3)),
      ...Array.from({ length: 2 }, () => abcAt(2)),
      ...Array.from({ length: 4 }, () => abcAt(1)),
      ...Array.from({ length: 6 }, () => abcAt(0)),
    ];
    const result = computeFrequencyTrend(events, NOW, 4);
    expect(result.sufficientData).toBe(true);
    expect(result.direction).toBe("rising");
    expect(result.slopeEventsPerWeek).toBeGreaterThan(0.3);
    expect(result.weeks).toHaveLength(4);
  });

  it("returns falling when weekly ABC counts decrease", () => {
    const events = [
      ...Array.from({ length: 6 }, () => abcAt(3)),
      ...Array.from({ length: 4 }, () => abcAt(2)),
      ...Array.from({ length: 2 }, () => abcAt(1)),
      ...Array.from({ length: 1 }, () => abcAt(0)),
    ];
    const result = computeFrequencyTrend(events, NOW, 4);
    expect(result.direction).toBe("falling");
    expect(result.slopeEventsPerWeek).toBeLessThan(-0.3);
  });

  it("returns stable when weekly counts are flat", () => {
    const events = [
      ...Array.from({ length: 3 }, () => abcAt(3)),
      ...Array.from({ length: 3 }, () => abcAt(2)),
      ...Array.from({ length: 3 }, () => abcAt(1)),
      ...Array.from({ length: 3 }, () => abcAt(0)),
    ];
    const result = computeFrequencyTrend(events, NOW, 4);
    expect(result.direction).toBe("stable");
    expect(result.slopeEventsPerWeek).toBe(0);
  });

  it("returns insufficient_data with fewer than two non-zero weeks", () => {
    const empty = computeFrequencyTrend([], NOW, 4);
    expect(empty.direction).toBe("insufficient_data");
    expect(empty.sufficientData).toBe(false);
    expect(empty.slopeEventsPerWeek).toBe(0);

    const oneWeek = computeFrequencyTrend([abcAt(0), abcAt(0), abcAt(0)], NOW, 4);
    expect(oneWeek.direction).toBe("insufficient_data");
    expect(oneWeek.sufficientData).toBe(false);
  });

  it("counts high-severity events in week buckets", () => {
    const events = [
      abcAt(1, "high"),
      abcAt(1, "medium"),
      abcAt(0, "high"),
      abcAt(0, "high"),
    ];
    const result = computeFrequencyTrend(events, NOW, 2);
    expect(result.weeks[0]?.highCount).toBe(1);
    expect(result.weeks[1]?.highCount).toBe(2);
  });
});

describe("computeRegulationTrend", () => {
  it("returns rising when enter requests increase across weeks", () => {
    const events = [
      { occurredAt: weekMidpoint(3), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(2), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(2), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(1), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(1), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(1), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(0), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(0), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(0), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(0), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(0), eventType: "regulation_exit_requested" },
    ];
    const result = computeRegulationTrend(events, NOW, 4);
    expect(result.sufficientData).toBe(true);
    expect(result.direction).toBe("rising");
  });

  it("returns falling when enter requests decline", () => {
    const events = [
      ...Array.from({ length: 5 }, () => ({
        occurredAt: weekMidpoint(3),
        eventType: "regulation_enter_requested",
      })),
      ...Array.from({ length: 3 }, () => ({
        occurredAt: weekMidpoint(2),
        eventType: "regulation_enter_requested",
      })),
      ...Array.from({ length: 1 }, () => ({
        occurredAt: weekMidpoint(0),
        eventType: "regulation_enter_requested",
      })),
    ];
    const result = computeRegulationTrend(events, NOW, 4);
    expect(result.direction).toBe("falling");
  });

  it("returns stable when enter counts are flat", () => {
    const events = [3, 2, 1, 0].flatMap((w) => [
      { occurredAt: weekMidpoint(w), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(w), eventType: "regulation_enter_requested" },
    ]);
    const result = computeRegulationTrend(events, NOW, 4);
    expect(result.direction).toBe("stable");
  });

  it("returns insufficient_data without two weeks of enters", () => {
    const result = computeRegulationTrend(
      [{ occurredAt: weekMidpoint(0), eventType: "regulation_enter_requested" }],
      NOW,
      4,
    );
    expect(result.direction).toBe("insufficient_data");
    expect(result.sufficientData).toBe(false);
  });

  it("computes completedExitRate per week", () => {
    const events = [
      { occurredAt: weekMidpoint(0), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(0), eventType: "regulation_enter_requested" },
      { occurredAt: weekMidpoint(0), eventType: "regulation_exit_requested" },
      { occurredAt: weekMidpoint(1), eventType: "regulation_enter_requested" },
    ];
    const result = computeRegulationTrend(events, NOW, 2);
    expect(result.weeks[1]?.completedExitRate).toBe(0.5);
    expect(result.weeks[0]?.completedExitRate).toBe(0);
  });
});

describe("computeAdherence7d dataQualityNote", () => {
  it("notes when no recommendations were active", () => {
    const result = computeAdherence7d([], []);
    expect(result.dataQualityNote).toBe(
      "No recommendations were active this period; adherence cannot be computed.",
    );
    expect(result.recommendedCount).toBe(0);
    expect(result.rate).toBe(0);
  });

  it("notes when ≥3 recommendations have zero completions", () => {
    const result = computeAdherence7d(
      [],
      [
        ranked("ENABLE_REGULATION_MODE"),
        ranked("PREPARE_QUIET_SPACE"),
        ranked("LOG_ABC_WITH_CONTEXT_TAGS"),
      ],
    );
    expect(result.recommendedCount).toBe(3);
    expect(result.completedCount).toBe(0);
    expect(result.dataQualityNote).toBe(
      "No completions recorded. Log completions when caregivers finish recommended actions.",
    );
  });

  it("returns null when completions exist or recommendation count is low", () => {
    const withCompletion = computeAdherence7d(
      [{ interventionId: "ENABLE_REGULATION_MODE", completedAt: NOW }],
      [
        ranked("ENABLE_REGULATION_MODE"),
        ranked("PREPARE_QUIET_SPACE"),
        ranked("LOG_ABC_WITH_CONTEXT_TAGS"),
      ],
    );
    expect(withCompletion.dataQualityNote).toBeNull();
    expect(withCompletion.completedCount).toBe(1);

    const fewRecs = computeAdherence7d([], [ranked("ENABLE_REGULATION_MODE"), ranked("PREPARE_QUIET_SPACE")]);
    expect(fewRecs.dataQualityNote).toBeNull();
  });
});
