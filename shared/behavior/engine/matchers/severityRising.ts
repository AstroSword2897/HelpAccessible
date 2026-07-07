// Evidence: bcba_demand_reduction — see docs/behavior-evidence-map.md
import { mergeAnalyticsConfig, type AnalyticsConfig } from "../../analytics/config";
import { confidenceFromCount } from "../../patternDetection";
import type { PatternDetectionMetrics } from "../../patternDetection";
import { detectedPatternSchema } from "../../patternTaxonomy";
import type { PatternMatcher } from "./types";

export function matchSeverityRising(
  metrics: PatternDetectionMetrics,
  config: AnalyticsConfig,
) {
  const { windowDays } = metrics;
  const refScale = config.confidenceReferenceScale;

  if (
    metrics.priorHighRate != null &&
    metrics.recentHighRate != null &&
    metrics.priorTotal > 0 &&
    metrics.recentHighRate > metrics.priorHighRate + config.severityRateDelta
  ) {
    return detectedPatternSchema.parse({
      patternId: "SEVERITY_RISING",
      severity:
        metrics.recentHighRate >= (metrics.priorHighRate ?? 0) + config.severityRateDelta * 2
          ? "action"
          : "watch",
      confidence: confidenceFromCount(metrics.recentHigh, 2, refScale),
      title: "Rising high-severity rate",
      summary: `High-severity rate ${(metrics.recentHighRate * 100).toFixed(0)}% (${metrics.recentHigh}/${metrics.recentTotal}) vs prior ${(metrics.priorHighRate * 100).toFixed(0)}% (${metrics.priorHigh}/${metrics.priorTotal}).`,
      evidence: {
        count: metrics.recentHigh,
        threshold: config.severityRateDelta,
        windowDays,
        highRate: metrics.recentHighRate,
        priorHighRate: metrics.priorHighRate,
        rawHighCount: metrics.recentHigh,
        priorRawHighCount: metrics.priorHigh,
        totalCount: metrics.recentTotal,
        priorTotalCount: metrics.priorTotal,
      },
    });
  }
  return null;
}

export const severityRisingMatcher: PatternMatcher = {
  id: "SEVERITY_RISING",
  kind: "threshold",
  match: (metrics, config) => matchSeverityRising(metrics, config),
  fixture: () => ({
    input: {
      childId: 1,
      behaviorEvents: [],
      tabletEvents: [],
      windowDays: 28,
      now: new Date("2026-05-28T12:00:00.000Z"),
    },
    expected: null,
  }),
};
