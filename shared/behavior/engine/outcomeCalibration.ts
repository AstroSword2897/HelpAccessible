/**
 * Outcome feedback calibration — deterministic B7 → B3/B6 bounds.
 * Formulas documented for BCBA review; see docs/behavior-evidence-map.md.
 */

export const OutcomeCalibration = {
  /** Confidence boost when intervention completed within 7d of recommendation */
  completionConfidenceBoost: 0.05,
  completionWindowDays: 7,

  /** Cap engineConfidence when recommended ≥3× with 0 completions in 28d */
  neglectConfidenceCap: 0.6,
  neglectRecommendationThreshold: 3,
  neglectWindowDays: 28,

  /** B6 priority adjustment (matches interventionRules escalationBoost) */
  neglectPriorityPenalty: -25,

  /** Flag possible adverse outcome when high-severity count rises post-intervention */
  adverseHighCountDelta: 2,
} as const;

export type OutcomeFeedbackInput = {
  patternId: string;
  engineConfidence: number;
  recommendationCountsSince28d?: number;
  completionCountsSince28d?: number;
  completedWithin7d?: boolean;
};

export type OutcomeFeedbackResult = {
  engineConfidence: number;
  impacts: Array<{
    kind: "completion_boost" | "neglect_cap";
    patternId: string;
    message: string;
    evidenceCitationKey: string;
  }>;
};

export function applyOutcomeFeedbackToPattern(input: OutcomeFeedbackInput): OutcomeFeedbackResult {
  let confidence = input.engineConfidence;
  const impacts: OutcomeFeedbackResult["impacts"] = [];

  if (input.completedWithin7d) {
    confidence = Math.min(1, confidence + OutcomeCalibration.completionConfidenceBoost);
    impacts.push({
      kind: "completion_boost",
      patternId: input.patternId,
      message: `Recent completion within ${OutcomeCalibration.completionWindowDays}d — confidence +${OutcomeCalibration.completionConfidenceBoost}`,
      evidenceCitationKey: "reinforcement_differential",
    });
  }

  const recCount = input.recommendationCountsSince28d ?? 0;
  const compCount = input.completionCountsSince28d ?? 0;
  if (recCount >= OutcomeCalibration.neglectRecommendationThreshold && compCount === 0) {
    if (confidence > OutcomeCalibration.neglectConfidenceCap) {
      confidence = OutcomeCalibration.neglectConfidenceCap;
      impacts.push({
        kind: "neglect_cap",
        patternId: input.patternId,
        message: `Recommended ${recCount}× with 0 completions in ${OutcomeCalibration.neglectWindowDays}d — confidence capped at ${OutcomeCalibration.neglectConfidenceCap}`,
        evidenceCitationKey: "reinforcement_differential",
      });
    }
  }

  return { engineConfidence: confidence, impacts };
}

/**
 * Observational signal only — recorded in outcomeImpacts / engine trace.
 * Does not alter scoring, ranking, confidence, suppression, or recommendation visibility.
 */
export function detectPossibleAdverse(input: {
  priorSnapshotHighCount?: number;
  currentHighCount?: number;
  hadRecentCompletion?: boolean;
}): boolean {
  if (!input.hadRecentCompletion) return false;
  if (input.priorSnapshotHighCount == null || input.currentHighCount == null) return false;
  return (
    input.currentHighCount - input.priorSnapshotHighCount >= OutcomeCalibration.adverseHighCountDelta
  );
}
