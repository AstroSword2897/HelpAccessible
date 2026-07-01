// Evidence: mand_training — see docs/behavior-evidence-map.md
import type { AnalyticsConfig } from "../../analytics/config";
import type { PatternDetectionMetrics } from "../../patternDetection";
import { detectedPatternSchema } from "../../patternTaxonomy";
import type { PatternMatcher } from "./types";

export function matchEngagementGap(metrics: PatternDetectionMetrics, _config: AnalyticsConfig) {
  const { windowDays } = metrics;

  if (metrics.abcEventCount >= 3 && metrics.tabletEngagement.communicationTaps === 0) {
    const nearMiss = metrics.nearMissCommunicationTaps > 0;
    return detectedPatternSchema.parse({
      patternId: "ENGAGEMENT_GAP",
      severity: "watch",
      confidence: nearMiss ? 0.375 : 0.75,
      title: nearMiss
        ? "ABC logged without recent tablet communication"
        : "ABC logged without tablet communication",
      summary: nearMiss
        ? "Behavior entries were logged but no communication taps in this window; older taps exist outside the window."
        : "Behavior entries were logged but no tablet communication taps were recorded in this window.",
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
  id: "ENGAGEMENT_GAP",
  kind: "threshold",
  match: (metrics, config) => matchEngagementGap(metrics, config),
  fixture: () => ({
    input: { childId: 1, behaviorEvents: [], tabletEvents: [] },
    expected: null,
  }),
};
