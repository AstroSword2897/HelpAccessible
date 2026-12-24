/**
 * AV-01 independent reference for baseline initialisation and reconciliation
 * (docs/verification/AV-01-adaptive-state.md §3.2–3.3). Types only from production; see av01.independence.test.ts.
 */
import type { AdaptiveBaselineInput, AdaptiveStateVector } from "@shared/adaptive/model";
import { refClamp } from "./referenceReducer";

/** ADP-2 §3.2: the value an unanswered domain's field holds, marked unscored. */
const PLACEHOLDER = 0.5;

type Assessed = "communicationAccess" | "regulationStability" | "executiveFunctionSupportNeed" | "interactionTolerance";
const ASSESSED_ORDER: readonly Assessed[] = [
  "communicationAccess",
  "regulationStability",
  "executiveFunctionSupportNeed",
  "interactionTolerance",
];

/** A support level 1–3 (3 = most support) to readiness: (4 − s) / 3. */
function invert(score: number): number {
  return refClamp((4 - score) / 3);
}

/** ADP-2 §3.1: a skill answer 1–3 (1 = "Limited / rarely") to s / 3. */
function skill(score: number): number {
  return refClamp(score / 3);
}

function withUnscored(state: AdaptiveStateVector, unscored: ReadonlySet<Assessed>): AdaptiveStateVector {
  const { unscoredFields: _dropped, ...rest } = state;
  const list = ASSESSED_ORDER.filter((field) => unscored.has(field));
  return (list.length > 0 ? { ...rest, unscoredFields: list } : rest) as AdaptiveStateVector;
}

export function referenceBaseline(input: AdaptiveBaselineInput): AdaptiveStateVector {
  const sound = input.soundEnabled ?? true;
  const vibration = input.vibrationEnabled ?? true;
  const visual = input.visualFeedbackEnabled ?? true;
  const complexity = input.recommendedComplexity ?? input.complexityLevel ?? 1;
  const supportLevel = input.assessmentSupportLevel ?? 4 - complexity;
  const d = input.domainScores ?? {};
  const unscored = new Set<Assessed>();
  const domain = (field: Assessed, score: number | undefined, map: (s: number) => number) => {
    if (score == null) {
      unscored.add(field);
      return PLACEHOLDER;
    }
    return map(score);
  };
  return withUnscored({
    schemaVersion: 2,
    communicationAccess: domain("communicationAccess", d.communication, skill),
    regulationStability: domain("regulationStability", d.social, skill),
    executiveFunctionSupportNeed: domain("executiveFunctionSupportNeed", d.adaptive, invert),
    interactionTolerance: domain("interactionTolerance", d.play, skill),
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
  }, unscored);
}

export function referenceReconcile(live: AdaptiveStateVector, input: AdaptiveBaselineInput): AdaptiveStateVector {
  const base = referenceBaseline(input);
  const baseUnscored = new Set(base.unscoredFields ?? []);
  const liveUnscored = new Set(live.unscoredFields ?? []);
  const gain = live.aacCommunicationGain ?? 0;
  const unscored = new Set<Assessed>();
  // REC-REQ-02 / ADP-2 §3.3: the new baseline plus the Talk gain; unscored only with no score and no gain.
  if (baseUnscored.has("communicationAccess") && gain === 0) unscored.add("communicationAccess");
  if (baseUnscored.has("executiveFunctionSupportNeed")) unscored.add("executiveFunctionSupportNeed");
  // REC-REQ-01 / ADP-2 §3.3: a live value is kept; a placeholder takes the new baseline.
  const keep = (field: "regulationStability" | "interactionTolerance"): number => {
    if (!liveUnscored.has(field)) return live[field];
    if (baseUnscored.has(field)) unscored.add(field);
    return base[field];
  };
  return withUnscored({
    ...live,
    presentationPacePreset: base.presentationPacePreset,
    executiveFunctionSupportNeed: base.executiveFunctionSupportNeed,
    communicationAccess: refClamp(base.communicationAccess + gain),
    supports: { ...base.supports },
    // REC-REQ-03: never lowers live sensory load.
    sensoryLoad: {
      sound: Math.max(live.sensoryLoad.sound, base.sensoryLoad.sound),
      visual: Math.max(live.sensoryLoad.visual, base.sensoryLoad.visual),
      haptic: Math.max(live.sensoryLoad.haptic, base.sensoryLoad.haptic),
    },
    // REC-REQ-04: the average.
    transitionReadiness: refClamp((live.transitionReadiness + base.transitionReadiness) / 2),
    regulationStability: keep("regulationStability"),
    interactionTolerance: keep("interactionTolerance"),
    // sessionDemand stays as in `live` (spread above).
  }, unscored);
}
