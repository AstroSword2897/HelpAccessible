// Evidence: geiger2010_fct_escape — see docs/behavior-evidence-map.md
import type { AnalyticsConfig } from "../../analytics/config";
import { confidenceFromCount } from "../../patternDetection";
import type { PatternDetectionMetrics } from "../../patternDetection";
import { antecedentBehaviorSummary, detectedPatternSchema, PATTERN_TAXONOMY_META, type DetectedPattern } from "../../patternTaxonomy";

export function matchAbCorrelation(
  metrics: PatternDetectionMetrics,
  config: AnalyticsConfig,
): DetectedPattern[] {
  const patterns: DetectedPattern[] = [];
  const { windowDays } = metrics;
  const refScale = config.confidenceReferenceScale;
  const topLoops = metrics.triggerLoops.slice(0, 2);

  for (let index = 0; index < topLoops.length; index += 1) {
    const loop = topLoops[index];
    const highFraction = loop.count > 0 ? loop.highCount / loop.count : 0;
    const isEscalating =
      loop.count >= config.correlationEscalatingMinCount &&
      highFraction >= config.escalatingHighSeverityFraction;

    if (isEscalating) {
      patterns.push(
        detectedPatternSchema.parse({
          patternId: "A_B_HIGH_CORRELATION_ESCALATING",
          severity: "action",
          confidence: confidenceFromCount(loop.count, config.correlationEscalatingMinCount, refScale),
          title: PATTERN_TAXONOMY_META.A_B_HIGH_CORRELATION_ESCALATING.label,
          summary: antecedentBehaviorSummary({ antecedent: loop.antecedent, behavior: loop.behavior, count: loop.count, windowDays, highPercent: Math.round(highFraction * 100), situationTag: loop.situationTag }),
          evidence: {
            count: loop.count,
            threshold: config.correlationEscalatingMinCount,
            windowDays,
            sampleLabels: [loop.antecedent, loop.behavior],
            antecedents: [loop.antecedentNorm],
            // TRIG-1: a loop grouped by its situation tag says so; its labels are then the newest entry's.
            ...(loop.situationTag ? { situationTag: loop.situationTag } : {}),
            instanceKey: `loop-${index}`,
          },
        }),
      );
    } else {
      patterns.push(
        detectedPatternSchema.parse({
          patternId: "A_B_HIGH_CORRELATION",
          severity: "watch",
          confidence: confidenceFromCount(loop.count, config.correlationLoopMinCount, refScale),
          title: PATTERN_TAXONOMY_META.A_B_HIGH_CORRELATION.label,
          summary: antecedentBehaviorSummary({ antecedent: loop.antecedent, behavior: loop.behavior, count: loop.count, windowDays, situationTag: loop.situationTag }),
          evidence: {
            count: loop.count,
            threshold: config.correlationLoopMinCount,
            windowDays,
            sampleLabels: [loop.antecedent, loop.behavior],
            antecedents: [loop.antecedentNorm],
            // TRIG-1: a loop grouped by its situation tag says so; its labels are then the newest entry's.
            ...(loop.situationTag ? { situationTag: loop.situationTag } : {}),
            instanceKey: `loop-${index}`,
          },
        }),
      );
    }
  }

  return patterns;
}

export const abCorrelationMatcherIds = ["A_B_HIGH_CORRELATION", "A_B_HIGH_CORRELATION_ESCALATING"] as const;
