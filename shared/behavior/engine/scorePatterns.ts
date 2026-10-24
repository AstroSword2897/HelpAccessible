import type { DetectedPattern } from "../patternTaxonomy";
import type { ScoredPattern } from "./types";
import { detectedPatternToInstance } from "./types";
import type { RecommendationEngineContext } from "../interventionRules";
import type { OutcomeImpact } from "./types";

/**
 * B3: confidence from observations only. Outcome feedback is per intervention and lives in B6
 * (outcomeCalibration.ts, C-2 §3.1); caregiver applies and completions never change a pattern's confidence.
 * `engineContext` is accepted for signature stability and is not read.
 */
export function scorePatterns(
  patterns: DetectedPattern[],
  _engineContext?: RecommendationEngineContext,
  matchKind: "registry" | "legacy" = "legacy",
): { scored: ScoredPattern[]; outcomeImpacts: OutcomeImpact[] } {
  const scored: ScoredPattern[] = patterns.map((pattern) => {
    const instance = detectedPatternToInstance(pattern, matchKind);
    return {
      ...instance,
      instanceKey: pattern.evidence.instanceKey ?? pattern.patternId,
      severity:
        pattern.patternId === "INTERACTION_DATA_GAP" || pattern.patternId === "ENGAGEMENT_GAP"
          ? pattern.severity === "action"
            ? "watch"
            : pattern.severity
          : instance.severity,
    };
  });
  return { scored, outcomeImpacts: [] };
}
