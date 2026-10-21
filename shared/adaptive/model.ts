import { z } from "zod";
import {
  ADAPTIVE_MAX_SIMULTANEOUS_CHOICES,
  ADAPTIVE_MIN_SIMULTANEOUS_CHOICES,
  ADAPTIVE_STATE_SCHEMA_VERSION,
  ADAPTIVE_VECTOR_MAX,
  ADAPTIVE_VECTOR_MIN,
} from "./constants";

const adaptiveScalarSchema = z.number().min(ADAPTIVE_VECTOR_MIN).max(ADAPTIVE_VECTOR_MAX);

export const adaptiveLandscapeIdSchema = z.enum([
  "CALM_REGULATION",
  "STRUCTURED_AAC",
  "FOCUSED_LEARNING",
  "MINIMAL_OVERLOAD",
  "ADAPTIVE_DEFAULT",
]);
export type AdaptiveLandscapeId = z.infer<typeof adaptiveLandscapeIdSchema>;

export const adaptiveModeSchema = z.enum(["communicate", "prompts", "games"]);
export type AdaptiveMode = z.infer<typeof adaptiveModeSchema>;

export const adaptiveActionIdSchema = z.enum([
  "communicate",
  "playVoice",
  "openAsl",
  "startPrompts",
  "startGames",
  "switchMode",
  "enterRegulationMode",
  "exitRegulationMode",
]);
export type AdaptiveActionId = z.infer<typeof adaptiveActionIdSchema>;

export const adaptiveDensitySchema = z.enum(["low", "medium", "high"]);
export type AdaptiveDensity = z.infer<typeof adaptiveDensitySchema>;

export const adaptiveIntensitySchema = z.enum(["low", "medium", "high"]);
export type AdaptiveIntensity = z.infer<typeof adaptiveIntensitySchema>;

export const adaptiveSensoryLoadSchema = z.object({
  sound: adaptiveScalarSchema,
  visual: adaptiveScalarSchema,
  haptic: adaptiveScalarSchema,
});
export type AdaptiveSensoryLoad = z.infer<typeof adaptiveSensoryLoadSchema>;

export const adaptiveFeatureSupportSchema = z.object({
  audioEnabled: z.boolean(),
  vibrationEnabled: z.boolean(),
  visualFeedbackEnabled: z.boolean(),
  choiceLimitCap: z.number().int().min(ADAPTIVE_MIN_SIMULTANEOUS_CHOICES).max(ADAPTIVE_MAX_SIMULTANEOUS_CHOICES),
});
export type AdaptiveFeatureSupport = z.infer<typeof adaptiveFeatureSupportSchema>;

export const adaptiveStateVectorSchema = z.object({
  schemaVersion: z.literal(ADAPTIVE_STATE_SCHEMA_VERSION),
  communicationAccess: adaptiveScalarSchema,
  regulationStability: adaptiveScalarSchema,
  sensoryLoad: adaptiveSensoryLoadSchema,
  /** Caregiver/assessment complexity 1–3 mapped to UI pace; not ability, latency, or diagnosis. */
  presentationPacePreset: adaptiveScalarSchema,
  executiveFunctionSupportNeed: adaptiveScalarSchema,
  interactionTolerance: adaptiveScalarSchema,
  transitionReadiness: adaptiveScalarSchema,
  sessionDemand: adaptiveScalarSchema,
  supports: adaptiveFeatureSupportSchema,
});
export type AdaptiveStateVector = z.infer<typeof adaptiveStateVectorSchema>;

export const adaptiveBaselineInputSchema = z.object({
  soundEnabled: z.boolean().default(true),
  vibrationEnabled: z.boolean().default(true),
  visualFeedbackEnabled: z.boolean().default(true),
  complexityLevel: z.number().int().min(1).max(3).default(1),
  recommendedComplexity: z.number().int().min(1).max(3).optional(),
  assessmentSupportLevel: z.number().int().min(1).max(3).optional(),
  domainScores: z
    .object({
      communication: z.number().int().min(1).max(3).optional(),
      social: z.number().int().min(1).max(3).optional(),
      adaptive: z.number().int().min(1).max(3).optional(),
      play: z.number().int().min(1).max(3).optional(),
      physical: z.number().int().min(1).max(3).optional(),
      advanced: z.number().int().min(1).max(3).optional(),
    })
    .partial()
    .optional(),
});
export type AdaptiveBaselineInput = z.infer<typeof adaptiveBaselineInputSchema>;

export const adaptiveDerivedMetricsSchema = z.object({
  sessionLoadScore: adaptiveScalarSchema,
  stabilityIndex: adaptiveScalarSchema,
  adaptationConsistencyScore: adaptiveScalarSchema,
  communicationSuccessRate: adaptiveScalarSchema,
  safetyViolationCount: z.number().int().min(0),
});
export type AdaptiveDerivedMetrics = z.infer<typeof adaptiveDerivedMetricsSchema>;

export function clampAdaptiveValue(value: number): number {
  if (Number.isNaN(value) || !Number.isFinite(value)) return ADAPTIVE_VECTOR_MIN;
  return Math.max(ADAPTIVE_VECTOR_MIN, Math.min(ADAPTIVE_VECTOR_MAX, value));
}

export function clampChoiceLimit(value: number): number {
  if (!Number.isFinite(value)) return ADAPTIVE_MAX_SIMULTANEOUS_CHOICES;
  return Math.max(
    ADAPTIVE_MIN_SIMULTANEOUS_CHOICES,
    Math.min(ADAPTIVE_MAX_SIMULTANEOUS_CHOICES, Math.round(value)),
  );
}

function normalizeDomainScore(value: number | undefined): number {
  if (value == null) return 2;
  return Math.max(1, Math.min(3, Math.round(value)));
}

function invertSupportScore(score: number): number {
  return clampAdaptiveValue((4 - score) / 3);
}

export function reconcileAdaptiveStateWithBaseline(
  current: AdaptiveStateVector,
  baselineInput: AdaptiveBaselineInput,
): AdaptiveStateVector {
  const fromBaseline = deriveAdaptiveStateFromBaseline(baselineInput);
  return adaptiveStateVectorSchema.parse({
    ...current,
    presentationPacePreset: fromBaseline.presentationPacePreset,
    executiveFunctionSupportNeed: fromBaseline.executiveFunctionSupportNeed,
    communicationAccess: fromBaseline.communicationAccess,
    supports: { ...fromBaseline.supports },
    sensoryLoad: {
      sound: Math.max(current.sensoryLoad.sound, fromBaseline.sensoryLoad.sound),
      visual: Math.max(current.sensoryLoad.visual, fromBaseline.sensoryLoad.visual),
      haptic: Math.max(current.sensoryLoad.haptic, fromBaseline.sensoryLoad.haptic),
    },
    sessionDemand: current.sessionDemand,
    regulationStability: current.regulationStability,
    interactionTolerance: current.interactionTolerance,
    transitionReadiness: clampAdaptiveValue(
      (current.transitionReadiness + fromBaseline.transitionReadiness) / 2,
    ),
  });
}

export function deriveAdaptiveStateFromBaseline(
  baselineInput: AdaptiveBaselineInput,
): AdaptiveStateVector {
  const baseline = adaptiveBaselineInputSchema.parse(baselineInput);
  const domainScores = baseline.domainScores ?? {};
  const complexitySource = baseline.recommendedComplexity ?? baseline.complexityLevel;
  // Assessment support and learning complexity intentionally run in opposite
  // directions: Level 3 support maps to Level 1 complexity, and vice versa.
  const supportLevel = baseline.assessmentSupportLevel ?? 4 - complexitySource;
  const communicationScore = normalizeDomainScore(domainScores.communication);
  const adaptiveScore = normalizeDomainScore(domainScores.adaptive);
  const socialScore = normalizeDomainScore(domainScores.social);
  const playScore = normalizeDomainScore(domainScores.play);

  return adaptiveStateVectorSchema.parse({
    schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
    communicationAccess: invertSupportScore(communicationScore),
    regulationStability: invertSupportScore(socialScore),
    sensoryLoad: {
      sound: baseline.soundEnabled ? 0.2 : 0.65,
      visual: baseline.visualFeedbackEnabled ? 0.25 : 0.55,
      haptic: baseline.vibrationEnabled ? 0.2 : 0.5,
    },
    presentationPacePreset: clampAdaptiveValue(complexitySource / 3),
    executiveFunctionSupportNeed: invertSupportScore(adaptiveScore),
    interactionTolerance: invertSupportScore(playScore),
    transitionReadiness: invertSupportScore(supportLevel),
    sessionDemand: 0.2,
    supports: {
      audioEnabled: baseline.soundEnabled,
      vibrationEnabled: baseline.vibrationEnabled,
      visualFeedbackEnabled: baseline.visualFeedbackEnabled,
      choiceLimitCap: clampChoiceLimit(5 - supportLevel),
    },
  });
}

export function computeAdaptiveMetrics(state: AdaptiveStateVector): AdaptiveDerivedMetrics {
  const sessionLoadScore = clampAdaptiveValue(
    (state.sessionDemand + state.executiveFunctionSupportNeed + (1 - state.presentationPacePreset)) / 3,
  );
  const stabilityIndex = clampAdaptiveValue(
    (state.regulationStability + state.transitionReadiness + state.interactionTolerance) / 3,
  );
  const adaptationConsistencyScore = clampAdaptiveValue(
    (state.communicationAccess + state.regulationStability + (1 - sessionLoadScore)) / 3,
  );
  return adaptiveDerivedMetricsSchema.parse({
    sessionLoadScore,
    stabilityIndex,
    adaptationConsistencyScore,
    communicationSuccessRate: clampAdaptiveValue(state.communicationAccess),
    safetyViolationCount: 0,
  });
}
