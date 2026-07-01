// Evidence: geiger2010_fct_escape — see docs/behavior-evidence-map.md
import type { AnalyticsConfig } from "../../analytics/config";
import { confidenceFromCount } from "../../patternDetection";
import type { PatternDetectionMetrics } from "../../patternDetection";
import { detectedPatternSchema, type DetectedPattern } from "../../patternTaxonomy";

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
      loop.count >= 3 && highFraction >= config.escalatingHighSeverityFraction;

    if (isEscalating) {
      patterns.push(
        detectedPatternSchema.parse({
          patternId: "A_B_HIGH_CORRELATION_ESCALATING",
          severity: "action",
          confidence: confidenceFromCount(loop.count, 3, refScale),
          title: "Escalating antecedent → behavior correlation",
          summary: `"${loop.antecedent}" often precedes "${loop.behavior}" (${loop.count} times in ${windowDays} days; ${Math.round(highFraction * 100)}% high severity).`,
          evidence: {
            count: loop.count,
            threshold: 3,
            windowDays,
            sampleLabels: [loop.antecedent, loop.behavior],
            antecedents: [loop.antecedentNorm],
            instanceKey: `loop-${index}`,
          },
        }),
      );
    } else {
      patterns.push(
        detectedPatternSchema.parse({
          patternId: "A_B_HIGH_CORRELATION",
          severity: "watch",
          confidence: confidenceFromCount(loop.count, 2, refScale),
          title: "Recurring antecedent → behavior correlation",
          summary: `"${loop.antecedent}" often precedes "${loop.behavior}" (${loop.count} times in ${windowDays} days).`,
          evidence: {
            count: loop.count,
            threshold: 2,
            windowDays,
            sampleLabels: [loop.antecedent, loop.behavior],
            antecedents: [loop.antecedentNorm],
            instanceKey: `loop-${index}`,
          },
        }),
      );
    }
  }

  return patterns;
}

export const abCorrelationMatcherIds = ["A_B_HIGH_CORRELATION", "A_B_HIGH_CORRELATION_ESCALATING"] as const;
