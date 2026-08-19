// Evidence: data_quality_mismatch — see docs/behavior-evidence-map.md
import type { AnalyticsConfig } from "../../analytics/config";
import type { PatternDetectionMetrics } from "../../patternDetection";
import { detectedPatternSchema } from "../../patternTaxonomy";
import type { PatternMatcher } from "./types";

export function matchEngagementGap(metrics: PatternDetectionMetrics, _config: AnalyticsConfig) {
  const { windowDays } = metrics;

  if (metrics.abcEventCount >= 3 && metrics.tabletEngagement.communicationTaps === 0) {
    const nearMiss = metrics.nearMissCommunicationTaps > 0;
    return detectedPatternSchema.parse({
      patternId: "INTERACTION_DATA_GAP",
      severity: "info",
      confidence: nearMiss ? 0.375 : 0.75,
      title: "Tablet and ABC logs do not overlap in this window",
      summary: nearMiss
        ? "Behavior logs and tablet taps do not overlap in this window. Older taps exist outside the window. Check whether the learner used speech, paper, or another device."
        : "Behavior logs and tablet taps do not overlap in this window. Check whether the learner used speech, paper, or another device.",
      evidence: {
        count: metrics.abcEventCount,
        threshold: 3,
        windowDays,
        nearMissLookback: nearMiss,
      },
    });
  }
  return null;
}

export const engagementGapMatcher: PatternMatcher = {
  id: "INTERACTION_DATA_GAP",
  kind: "threshold",
  match: (metrics, config) => matchEngagementGap(metrics, config),
  fixture: () => ({
    input: { childId: 1, behaviorEvents: [], tabletEvents: [] },
    expected: null,
  }),
};
