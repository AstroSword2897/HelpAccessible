import type { BehaviorPatternId } from "../../patternTaxonomy";
import { mergeAnalyticsConfig } from "../../analytics/config";
import { detectBehaviorPatternsDetailed, finalizePatterns, type PatternDetectionResult } from "../../patternDetection";
import type { PatternDetectionMetrics } from "../../patternDetection";
import type { DetectedPattern } from "../../patternTaxonomy";
import { matchAbCorrelation } from "./abCorrelation";
import { engagementGapMatcher } from "./engagementGap";
import { lowRecoveryRateMatcher } from "./lowRecoveryRate";
import { severityRisingMatcher } from "./severityRising";
import type { PatternMatcher } from "./types";

const REGISTRY_MATCHERS: PatternMatcher[] = [
  severityRisingMatcher,
  lowRecoveryRateMatcher,
  engagementGapMatcher,
];

export const REGISTRY_PATTERN_IDS = new Set<BehaviorPatternId>([
  "SEVERITY_RISING",
  "A_B_HIGH_CORRELATION",
  "A_B_HIGH_CORRELATION_ESCALATING",
  "LOW_RECOVERY_RATE",
  "INTERACTION_DATA_GAP",
]);

export function getPatternMatcherRegistry(): Map<BehaviorPatternId, PatternMatcher> {
  const map = new Map<BehaviorPatternId, PatternMatcher>();
  for (const matcher of REGISTRY_MATCHERS) {
    map.set(matcher.id, matcher);
  }
  return map;
}

export function detectPatternsWithRegistry(
  metrics: PatternDetectionMetrics,
  configInput?: Parameters<typeof mergeAnalyticsConfig>[0],
  useRegistry = true,
): DetectedPattern[] {
  return detectPatternsWithRegistryDetailed(metrics, configInput, useRegistry).patterns;
}

/** As detectPatternsWithRegistry, plus the ids held back for too few observations (M2). */
export function detectPatternsWithRegistryDetailed(
  metrics: PatternDetectionMetrics,
  configInput?: Parameters<typeof mergeAnalyticsConfig>[0],
  useRegistry = true,
): PatternDetectionResult {
  if (!useRegistry) {
    return detectBehaviorPatternsDetailed(metrics, configInput);
  }

  const config = mergeAnalyticsConfig({ windowDays: metrics.windowDays, ...configInput });
  const registryPatterns: DetectedPattern[] = [];

  const severity = severityRisingMatcher.match(metrics, config);
  if (severity) registryPatterns.push(severity);

  registryPatterns.push(...matchAbCorrelation(metrics, config));

  const recovery = lowRecoveryRateMatcher.match(metrics, config);
  if (recovery) registryPatterns.push(recovery);

  const engagement = engagementGapMatcher.match(metrics, config);
  if (engagement) registryPatterns.push(engagement);

  const legacy = detectBehaviorPatternsDetailed(metrics, configInput);
  const legacyFiltered = legacy.patterns.filter((p) => !REGISTRY_PATTERN_IDS.has(p.patternId));
  const finalized = finalizePatterns([...registryPatterns, ...legacyFiltered]);
  return {
    patterns: finalized.patterns,
    heldBack: [...finalized.heldBack, ...legacy.heldBack.filter((id) => !REGISTRY_PATTERN_IDS.has(id))],
  };
}
