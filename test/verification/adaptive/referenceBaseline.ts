/**
 * AV-01 independent reference for baseline initialisation and reconciliation
 * (docs/verification/AV-01-adaptive-state.md §3.2–3.3). Types only from production; see av01.independence.test.ts.
 */
import type { AdaptiveBaselineInput, AdaptiveStateVector } from "@shared/adaptive/model";
import { refClamp } from "./referenceReducer";

/** (4 − s) / 3: score 1 (most support) → 1, score 3 → 1/3. A missing score counts as 2 (BASE-REQ-05). */
function invert(score: number | undefined): number {
  return refClamp((4 - (score ?? 2)) / 3);
}

export function referenceBaseline(input: AdaptiveBaselineInput): AdaptiveStateVector {
  const sound = input.soundEnabled ?? true;
  const vibration = input.vibrationEnabled ?? true;
  const visual = input.visualFeedbackEnabled ?? true;
  const complexity = input.recommendedComplexity ?? input.complexityLevel ?? 1;
  const supportLevel = input.assessmentSupportLevel ?? 4 - complexity;
  const d = input.domainScores ?? {};
  return {
    schemaVersion: 2,
    communicationAccess: invert(d.communication),
    regulationStability: invert(d.social),
    executiveFunctionSupportNeed: invert(d.adaptive),
    interactionTolerance: invert(d.play),
    presentationPacePreset: refClamp(complexity / 3),
    transitionReadiness: invert(supportLevel),
    sessionDemand: 0.2,
    sensoryLoad: { sound: sound ? 0.2 : 0.65, visual: visual ? 0.25 : 0.55, haptic: vibration ? 0.2 : 0.5 },
    supports: {
      audioEnabled: sound,
      vibrationEnabled: vibration,
      visualFeedbackEnabled: visual,
      choiceLimitCap: Math.min(4, Math.max(1, 5 - supportLevel)),
    },
  };
}

export function referenceReconcile(live: AdaptiveStateVector, input: AdaptiveBaselineInput): AdaptiveStateVector {
  const base = referenceBaseline(input);
  return {
    ...live,
    // REC-REQ-02: from the new baseline.
    presentationPacePreset: base.presentationPacePreset,
    executiveFunctionSupportNeed: base.executiveFunctionSupportNeed,
    communicationAccess: base.communicationAccess,
    supports: { ...base.supports },
    // REC-REQ-03: never lowers live sensory load.
    sensoryLoad: {
      sound: Math.max(live.sensoryLoad.sound, base.sensoryLoad.sound),
      visual: Math.max(live.sensoryLoad.visual, base.sensoryLoad.visual),
      haptic: Math.max(live.sensoryLoad.haptic, base.sensoryLoad.haptic),
    },
    // REC-REQ-04: the average.
    transitionReadiness: refClamp((live.transitionReadiness + base.transitionReadiness) / 2),
    // REC-REQ-01: sessionDemand, regulationStability, interactionTolerance stay as in `live` (spread above).
  };
}
