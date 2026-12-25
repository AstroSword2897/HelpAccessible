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

/**
 * ADP-2 §3.2: the fields an assessment domain sets. When that domain was not answered, the field holds
 * ADAPTIVE_UNSCORED_PLACEHOLDER and is listed in `unscoredFields`, and no rule or metric acts on it.
 */
export const adaptiveScoredFieldSchema = z.enum([
  "communicationAccess",
  "regulationStability",
  "executiveFunctionSupportNeed",
  "interactionTolerance",
]);
export type AdaptiveScoredField = z.infer<typeof adaptiveScoredFieldSchema>;

/** ADP-2 §3.2: the value an unanswered domain's field holds. Nothing acts on it while the field is unscored. */
export const ADAPTIVE_UNSCORED_PLACEHOLDER = 0.5;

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
  /** ADP-2 §3.2: fields still holding the unanswered-domain placeholder. Absent means none. */
  unscoredFields: z.array(adaptiveScoredFieldSchema).optional(),
  /** ADP-2 §3.3: the communicationAccess that Talk (COMMUNICATION_SUCCEEDED) added; kept when the assessment changes. */
  aacCommunicationGain: adaptiveScalarSchema.optional(),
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

function normalizeDomainScore(value: number | undefined): number | null {
  if (value == null) return null;
  return Math.max(1, Math.min(3, Math.round(value)));
}

/** Support level 1–3 (3 = most support) to a value where higher means more ready. */
function invertSupportScore(score: number): number {
  return clampAdaptiveValue((4 - score) / 3);
}

/** ADP-2 §3.1: a domain answer 1–3 (1 = "Limited / rarely") to a value where higher means more of the skill. */
function skillScoreToValue(score: number): number {
  return clampAdaptiveValue(score / 3);
}

export function isAdaptiveFieldScored(state: AdaptiveStateVector, field: AdaptiveScoredField): boolean {
  return !(state.unscoredFields ?? []).includes(field);
}

/** Keeps the canonical field order and drops the list when it is empty, so a fully answered state has no key. */
export function withUnscoredFields<T extends AdaptiveStateVector>(
  state: T,
  unscored: ReadonlySet<AdaptiveScoredField>,
): T {
  const { unscoredFields: _previous, ...rest } = state;
  const ordered = adaptiveScoredFieldSchema.options.filter((field) => unscored.has(field));
  return (ordered.length > 0 ? { ...rest, unscoredFields: ordered } : rest) as T;
}

function unscoredSet(state: AdaptiveStateVector): Set<AdaptiveScoredField> {
  return new Set(state.unscoredFields ?? []);
}

/**
 * ADP-2 §3.3. Talk gains on communicationAccess are kept and Playtime changes are dropped; live regulation and
 * tolerance are kept, and placeholders take the new baseline; executive support need follows the new baseline.
 */
export function reconcileAdaptiveStateWithBaseline(
  current: AdaptiveStateVector,
  baselineInput: AdaptiveBaselineInput,
): AdaptiveStateVector {
  const fromBaseline = deriveAdaptiveStateFromBaseline(baselineInput);
  const baselineUnscored = unscoredSet(fromBaseline);
  const currentUnscored = unscoredSet(current);
  const aacGain = current.aacCommunicationGain ?? 0;
  const unscored = new Set<AdaptiveScoredField>();

  if (baselineUnscored.has("communicationAccess") && aacGain === 0) unscored.add("communicationAccess");
  if (baselineUnscored.has("executiveFunctionSupportNeed")) unscored.add("executiveFunctionSupportNeed");
  const keepLiveOrRebase = (field: "regulationStability" | "interactionTolerance"): number => {
    if (!currentUnscored.has(field)) return current[field];
    if (baselineUnscored.has(field)) unscored.add(field);
    return fromBaseline[field];
  };

  return adaptiveStateVectorSchema.parse(withUnscoredFields({
    ...current,
    presentationPacePreset: fromBaseline.presentationPacePreset,
    executiveFunctionSupportNeed: fromBaseline.executiveFunctionSupportNeed,
    communicationAccess: clampAdaptiveValue(fromBaseline.communicationAccess + aacGain),
    supports: { ...fromBaseline.supports },
    sensoryLoad: {
      sound: Math.max(current.sensoryLoad.sound, fromBaseline.sensoryLoad.sound),
      visual: Math.max(current.sensoryLoad.visual, fromBaseline.sensoryLoad.visual),
      haptic: Math.max(current.sensoryLoad.haptic, fromBaseline.sensoryLoad.haptic),
    },
    sessionDemand: current.sessionDemand,
    regulationStability: keepLiveOrRebase("regulationStability"),
    interactionTolerance: keepLiveOrRebase("interactionTolerance"),
    transitionReadiness: clampAdaptiveValue(
      (current.transitionReadiness + fromBaseline.transitionReadiness) / 2,
    ),
  }, unscored));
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
  const unscored = new Set<AdaptiveScoredField>();
  // ADP-2 §3.1–3.2: an answered domain sets its field; an unanswered one leaves the placeholder, marked unscored.
  const fromDomain = (field: AdaptiveScoredField, value: number | undefined, toValue: (score: number) => number) => {
    const score = normalizeDomainScore(value);
    if (score == null) {
      unscored.add(field);
      return ADAPTIVE_UNSCORED_PLACEHOLDER;
    }
    return toValue(score);
  };

  const state = {
    schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
    communicationAccess: fromDomain("communicationAccess", domainScores.communication, skillScoreToValue),
    regulationStability: fromDomain("regulationStability", domainScores.social, skillScoreToValue),
    sensoryLoad: {
      sound: baseline.soundEnabled ? 0.2 : 0.65,
      visual: baseline.visualFeedbackEnabled ? 0.25 : 0.55,
      haptic: baseline.vibrationEnabled ? 0.2 : 0.5,
    },
    presentationPacePreset: clampAdaptiveValue(complexitySource / 3),
    // A support need: a limited answer means more need, so this one runs the other way.
    executiveFunctionSupportNeed: fromDomain("executiveFunctionSupportNeed", domainScores.adaptive, invertSupportScore),
    interactionTolerance: fromDomain("interactionTolerance", domainScores.play, skillScoreToValue),
    transitionReadiness: invertSupportScore(supportLevel),
    sessionDemand: 0.2,
    supports: {
      audioEnabled: baseline.soundEnabled,
      vibrationEnabled: baseline.vibrationEnabled,
      visualFeedbackEnabled: baseline.visualFeedbackEnabled,
      choiceLimitCap: clampChoiceLimit(5 - supportLevel),
    },
  };
  return adaptiveStateVectorSchema.parse(withUnscoredFields(state, unscored));
}

type MetricTerm = { value: number; scored: boolean };

/** ADP-2 §3.2: the mean of the scored terms only; the neutral 0.5 when none is scored. */
function meanOfScored(terms: MetricTerm[]): number {
  const scored = terms.filter((term) => term.scored);
  if (scored.length === 0) return ADAPTIVE_UNSCORED_PLACEHOLDER;
  return clampAdaptiveValue(scored.reduce((sum, term) => sum + term.value, 0) / scored.length);
}

export function computeAdaptiveMetrics(state: AdaptiveStateVector): AdaptiveDerivedMetrics {
  const scored = (field: AdaptiveScoredField): MetricTerm => ({
    value: state[field],
    scored: isAdaptiveFieldScored(state, field),
  });
  const sessionLoadScore = meanOfScored([
    { value: state.sessionDemand, scored: true },
    scored("executiveFunctionSupportNeed"),
    { value: 1 - state.presentationPacePreset, scored: true },
  ]);
  const stabilityIndex = meanOfScored([
    scored("regulationStability"),
    { value: state.transitionReadiness, scored: true },
    scored("interactionTolerance"),
  ]);
  const adaptationConsistencyScore = meanOfScored([
    scored("communicationAccess"),
    scored("regulationStability"),
    { value: 1 - sessionLoadScore, scored: true },
  ]);
  return adaptiveDerivedMetricsSchema.parse({
    sessionLoadScore,
    stabilityIndex,
    adaptationConsistencyScore,
    communicationSuccessRate: isAdaptiveFieldScored(state, "communicationAccess")
      ? clampAdaptiveValue(state.communicationAccess)
      : ADAPTIVE_UNSCORED_PLACEHOLDER,
    safetyViolationCount: 0,
  });
}
