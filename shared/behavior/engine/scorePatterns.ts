import type { DetectedPattern } from "../patternTaxonomy";
import type { ScoredPattern } from "./types";
import { detectedPatternToInstance } from "./types";
import type { RecommendationEngineContext } from "../interventionRules";
import { applyOutcomeFeedbackToPattern } from "./outcomeCalibration";
import type { OutcomeImpact } from "./types";

export function scorePatterns(
  patterns: DetectedPattern[],
  engineContext?: RecommendationEngineContext,
  matchKind: "registry" | "legacy" = "legacy",
  applyOutcomeFeedback = false,
): { scored: ScoredPattern[]; outcomeImpacts: OutcomeImpact[] } {
  const outcomeImpacts: OutcomeImpact[] = [];
  const scored: ScoredPattern[] = [];

  for (const pattern of patterns) {
    const instance = detectedPatternToInstance(pattern, matchKind);

    let engineConfidence = instance.engineConfidence;
    if (applyOutcomeFeedback) {
      const recCounts = engineContext?.recommendationCountsSince28d ?? {};
      const compCounts = engineContext?.completionCountsSince28d ?? {};

      let completedWithin7d = false;
      if (engineContext?.lastCompletedAtByIntervention && engineContext.now) {
        const nowMs = engineContext.now.getTime();
        for (const [, iso] of Object.entries(engineContext.lastCompletedAtByIntervention)) {
          const ms = new Date(iso).getTime();
          if (!Number.isFinite(ms)) continue;
          const days = (nowMs - ms) / (24 * 60 * 60 * 1000);
          if (days <= 7 && days >= 0) {
            completedWithin7d = true;
            break;
          }
        }
      }

      const feedback = applyOutcomeFeedbackToPattern({
        patternId: pattern.patternId,
        engineConfidence: instance.engineConfidence,
        recommendationCountsSince28d: Object.values(recCounts).reduce((a, b) => a + b, 0),
        completionCountsSince28d: Object.values(compCounts).reduce((a, b) => a + b, 0),
        completedWithin7d,
      });

      for (const impact of feedback.impacts) {
        outcomeImpacts.push({
          kind: impact.kind,
          patternId: impact.patternId,
          message: impact.message,
          evidenceCitationKey: impact.evidenceCitationKey,
        });
      }
      engineConfidence = feedback.engineConfidence;
    }

    scored.push({
      ...instance,
      engineConfidence,
      instanceKey: pattern.evidence.instanceKey ?? pattern.patternId,
      severity:
        pattern.patternId === "INTERACTION_DATA_GAP" || pattern.patternId === "ENGAGEMENT_GAP"
          ? pattern.severity === "action"
            ? "watch"
            : pattern.severity
          : instance.severity,
    });
  }

  return { scored, outcomeImpacts };
}
