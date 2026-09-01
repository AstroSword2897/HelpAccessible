import { describe, expect, it } from "vitest";
import { DEFAULT_ANALYTICS_CONFIG, mergeAnalyticsConfig } from "../../analytics/config";
import type { PatternDetectionMetrics } from "../../patternDetection";
import { matchSeverityRising } from "./severityRising";
import { matchAbCorrelation } from "./abCorrelation";
import { matchEngagementGap } from "./engagementGap";
import { matchLowRecoveryRate } from "./lowRecoveryRate";

function baseMetrics(overrides: Partial<PatternDetectionMetrics> = {}): PatternDetectionMetrics {
  return {
    windowDays: 28,
    triggerLoops: [],
    recentHigh: 0,
    priorHigh: 0,
    recentTotal: 0,
    priorTotal: 0,
    recentHighRate: null,
    priorHighRate: null,
    topContextTags: [],
    recoveryStats: null,
    recoveryMinutesMedian: null,
    tabletEngagement: {
      communicationTaps: 0,
      promptCompletions: 0,
      promptStarts: 0,
      regulationRequests: 0,
      avgCommunicationsPerDay: null,
    },
    recentAvgCommunicationsPerDay: null,
    priorAvgCommunicationsPerDay: null,
    recentAbcEventCount: 0,
    priorAbcEventCount: 0,
    abcEventCount: 0,
    nearMissCommunicationTaps: 0,
    skippedEvents: [],
    severityCounts: Object.freeze({ low: 0, medium: 0, high: 0 }),
    tabletEventCountInWindow: 0,
    skippedEventCount: 0,
    ...overrides,
  };
}

const config = mergeAnalyticsConfig();

describe("matchSeverityRising", () => {
  it("fires watch when recent high rate exceeds prior by severityRateDelta", () => {
    const result = matchSeverityRising(
      baseMetrics({
        priorTotal: 10,
        recentTotal: 10,
        priorHigh: 1,
        recentHigh: 3,
        priorHighRate: 0.1,
        recentHighRate: 0.1 + config.severityRateDelta + 0.01,
      }),
      config,
    );
    expect(result?.patternId).toBe("SEVERITY_RISING");
    expect(result?.severity).toBe("watch");
    expect(result?.evidence.highRate).toBeCloseTo(0.1 + config.severityRateDelta + 0.01);
  });

  it("fires action when delta is at least 2× severityRateDelta", () => {
    const result = matchSeverityRising(
      baseMetrics({
        priorTotal: 10,
        recentTotal: 10,
        priorHigh: 1,
        recentHigh: 5,
        priorHighRate: 0.1,
        recentHighRate: 0.1 + config.severityRateDelta * 2,
      }),
      config,
    );
    expect(result?.severity).toBe("action");
  });

  it("returns null when priorTotal is 0 or rates missing", () => {
    expect(
      matchSeverityRising(
        baseMetrics({
          priorTotal: 0,
          priorHighRate: 0.1,
          recentHighRate: 0.5,
        }),
        config,
      ),
    ).toBeNull();

    expect(
      matchSeverityRising(
        baseMetrics({
          priorTotal: 5,
          priorHighRate: null,
          recentHighRate: 0.5,
        }),
        config,
      ),
    ).toBeNull();
  });

  it("returns null when rise is within threshold", () => {
    expect(
      matchSeverityRising(
        baseMetrics({
          priorTotal: 10,
          priorHighRate: 0.2,
          recentHighRate: 0.2 + config.severityRateDelta,
        }),
        config,
      ),
    ).toBeNull();
  });
});

describe("matchAbCorrelation", () => {
  it("emits A_B_HIGH_CORRELATION for non-escalating loops", () => {
    const patterns = matchAbCorrelation(
      baseMetrics({
        triggerLoops: [
          {
            antecedent: "Loud noise",
            behavior: "Covering ears",
            count: 2,
            highCount: 0,
            antecedentNorm: "loud noise",
          },
        ],
      }),
      config,
    );
    expect(patterns).toHaveLength(1);
    expect(patterns[0]?.patternId).toBe("A_B_HIGH_CORRELATION");
    expect(patterns[0]?.severity).toBe("watch");
    expect(patterns[0]?.evidence.instanceKey).toBe("loop-0");
    expect(patterns[0]?.evidence.antecedents).toEqual(["loud noise"]);
  });

  it("emits A_B_HIGH_CORRELATION_ESCALATING when high fraction meets threshold", () => {
    const patterns = matchAbCorrelation(
      baseMetrics({
        triggerLoops: [
          {
            antecedent: "Demand",
            behavior: "Escape",
            count: 4,
            highCount: 2,
            antecedentNorm: "demand",
          },
        ],
      }),
      config,
    );
    expect(patterns[0]?.patternId).toBe("A_B_HIGH_CORRELATION_ESCALATING");
    expect(patterns[0]?.severity).toBe("action");
  });

  it("only considers the top two trigger loops", () => {
    const patterns = matchAbCorrelation(
      baseMetrics({
        triggerLoops: [
          {
            antecedent: "A1",
            behavior: "B1",
            count: 5,
            highCount: 0,
            antecedentNorm: "a1",
          },
          {
            antecedent: "A2",
            behavior: "B2",
            count: 4,
            highCount: 0,
            antecedentNorm: "a2",
          },
          {
            antecedent: "A3",
            behavior: "B3",
            count: 3,
            highCount: 0,
            antecedentNorm: "a3",
          },
        ],
      }),
      config,
    );
    expect(patterns).toHaveLength(2);
    expect(patterns.map((p) => p.evidence.instanceKey)).toEqual(["loop-0", "loop-1"]);
  });

  it("returns empty array when there are no loops", () => {
    expect(matchAbCorrelation(baseMetrics(), config)).toEqual([]);
  });
});

describe("matchEngagementGap", () => {
  it("fires when abc≥3 and zero communication taps", () => {
    const result = matchEngagementGap(
      baseMetrics({
        abcEventCount: 3,
        tabletEngagement: {
          communicationTaps: 0,
          promptCompletions: 0,
          promptStarts: 0,
          regulationRequests: 0,
          avgCommunicationsPerDay: null,
        },
        nearMissCommunicationTaps: 0,
      }),
      config,
    );
    expect(result?.patternId).toBe("INTERACTION_DATA_GAP");
    expect(result?.confidence).toBe(config.interactionGapFullConfidence);
    expect(result?.evidence.nearMissLookback).toBe(false);
  });

  it("lowers confidence for near-miss lookback taps", () => {
    const result = matchEngagementGap(
      baseMetrics({
        abcEventCount: 5,
        nearMissCommunicationTaps: 2,
      }),
      config,
    );
    expect(result?.confidence).toBe(config.interactionGapNearMissConfidence);
    expect(result?.evidence.nearMissLookback).toBe(true);
    expect(result?.title).toContain("do not overlap");
  });

  it("returns null when abc count is below threshold or taps exist", () => {
    expect(matchEngagementGap(baseMetrics({ abcEventCount: config.interactionGapMinAbcCount - 1 }), config)).toBeNull();
    expect(
      matchEngagementGap(
        baseMetrics({
          abcEventCount: 5,
          tabletEngagement: {
            communicationTaps: 1,
            promptCompletions: 0,
            promptStarts: 0,
            regulationRequests: 0,
            avgCommunicationsPerDay: null,
          },
        }),
        config,
      ),
    ).toBeNull();
  });
});

describe("matchLowRecoveryRate", () => {
  it("fires when recoveryRate is below threshold", () => {
    const result = matchLowRecoveryRate(
      baseMetrics({
        recoveryStats: {
          recoveryRate: config.recoveryRateThreshold - 0.1,
          medianRecoveryMs: 10 * 60 * 1000,
          unrecoveredCount: 4,
          recoveryConfidence: "medium",
          recoveryConfidenceRuleId: "r1",
          recoveryConfidenceRationale: "sample",
          totalHighEvents: 5,
          matchedCount: 1,
        },
      }),
      config,
    );
    expect(result?.patternId).toBe("LOW_RECOVERY_RATE");
    expect(result?.evidence.recoveryRate).toBeCloseTo(config.recoveryRateThreshold - 0.1);
    expect(result?.evidence.unrecoveredCount).toBe(4);
  });

  it("fires when median recovery minutes meet threshold even if rate is ok", () => {
    const result = matchLowRecoveryRate(
      baseMetrics({
        recoveryStats: {
          recoveryRate: 0.9,
          medianRecoveryMs: config.recoveryMedianMinutesThreshold * 60 * 1000,
          unrecoveredCount: 0,
          recoveryConfidence: "high",
          recoveryConfidenceRuleId: null,
          recoveryConfidenceRationale: null,
          totalHighEvents: 3,
          matchedCount: 3,
        },
      }),
      config,
    );
    expect(result?.patternId).toBe("LOW_RECOVERY_RATE");
  });

  it("returns null without recovery stats or high events", () => {
    expect(matchLowRecoveryRate(baseMetrics(), config)).toBeNull();
    expect(
      matchLowRecoveryRate(
        baseMetrics({
          recoveryStats: {
            recoveryRate: 0.1,
            medianRecoveryMs: null,
            unrecoveredCount: 0,
            recoveryConfidence: null,
            recoveryConfidenceRuleId: null,
            recoveryConfidenceRationale: null,
            totalHighEvents: 0,
            matchedCount: 0,
          },
        }),
        config,
      ),
    ).toBeNull();
  });

  it("returns null when rate and median are both healthy", () => {
    expect(
      matchLowRecoveryRate(
        baseMetrics({
          recoveryStats: {
            recoveryRate: 0.8,
            medianRecoveryMs: 5 * 60 * 1000,
            unrecoveredCount: 0,
            recoveryConfidence: "high",
            recoveryConfidenceRuleId: null,
            recoveryConfidenceRationale: null,
            totalHighEvents: 4,
            matchedCount: 4,
          },
        }),
        config,
      ),
    ).toBeNull();
  });

  it("scales confidence by recoveryConfidence band", () => {
    const low = matchLowRecoveryRate(
      baseMetrics({
        recoveryStats: {
          recoveryRate: 0.2,
          medianRecoveryMs: null,
          unrecoveredCount: 3,
          recoveryConfidence: "low",
          recoveryConfidenceRuleId: "x",
          recoveryConfidenceRationale: "low band",
          totalHighEvents: 4,
          matchedCount: 1,
        },
      }),
      config,
    );
    const high = matchLowRecoveryRate(
      baseMetrics({
        recoveryStats: {
          recoveryRate: 0.2,
          medianRecoveryMs: null,
          unrecoveredCount: 3,
          recoveryConfidence: "high",
          recoveryConfidenceRuleId: "x",
          recoveryConfidenceRationale: "high band",
          totalHighEvents: 4,
          matchedCount: 1,
        },
      }),
      DEFAULT_ANALYTICS_CONFIG,
    );
    expect(low).not.toBeNull();
    expect(high).not.toBeNull();
    expect(low!.confidence).toBeLessThan(high!.confidence);
  });
});
