// Evidence: recovery_regulation — see docs/behavior-evidence-map.md
import type { AnalyticsConfig } from "../../analytics/config";
import { recoveryConfidenceMultiplier } from "../../analytics/config";
import { confidenceFromCount } from "../../patternDetection";
import type { PatternDetectionMetrics } from "../../patternDetection";
import { detectedPatternSchema, PATTERN_TAXONOMY_META } from "../../patternTaxonomy";
import type { PatternMatcher } from "./types";

export function matchLowRecoveryRate(metrics: PatternDetectionMetrics, config: AnalyticsConfig) {
  const { windowDays } = metrics;
  const refScale = config.confidenceReferenceScale;
  const rs = metrics.recoveryStats;

  if (!rs || rs.totalHighEvents < 1) return null;

  const medianMin = rs.medianRecoveryMs != null ? Math.round(rs.medianRecoveryMs / (60 * 1000)) : null;
  const shouldFire =
    rs.recoveryRate < config.recoveryRateThreshold ||
    (medianMin != null && medianMin >= config.recoveryMedianMinutesThreshold);

  if (!shouldFire) return null;

  const confidenceScale = recoveryConfidenceMultiplier(rs.recoveryConfidence, config);

  return detectedPatternSchema.parse({
    patternId: "LOW_RECOVERY_RATE",
    severity: "watch",
    confidence: confidenceFromCount(rs.totalHighEvents, 2, refScale) * confidenceScale,
    title: PATTERN_TAXONOMY_META.LOW_RECOVERY_RATE.label,
    summary: `${rs.matchedCount}/${rs.totalHighEvents} intensity episodes followed by tablet communication within window; ${rs.unrecoveredCount} unrecovered${medianMin != null ? `; median gap ~${medianMin} min when matched` : ""}${rs.recoveryConfidenceRationale ? ` (${rs.recoveryConfidenceRationale})` : ""}.`,
    evidence: {
      count: rs.matchedCount,
      threshold: rs.totalHighEvents,
      windowDays,
      recoveryRate: rs.recoveryRate,
      medianRecoveryMs: rs.medianRecoveryMs ?? undefined,
      unrecoveredCount: rs.unrecoveredCount,
      recoveryConfidence: rs.recoveryConfidence ?? undefined,
      recoveryConfidenceRuleId: rs.recoveryConfidenceRuleId ?? undefined,
      recoveryConfidenceRationale: rs.recoveryConfidenceRationale ?? undefined,
    },
  });
}

export const lowRecoveryRateMatcher: PatternMatcher = {
  id: "LOW_RECOVERY_RATE",
  kind: "threshold",
  match: (metrics, config) => matchLowRecoveryRate(metrics, config),
  fixture: () => ({
    input: { childId: 1, behaviorEvents: [], tabletEvents: [] },
    expected: null,
  }),
};
