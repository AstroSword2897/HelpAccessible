import { z } from "zod";
import {
  ADAPTIVE_MAX_SIMULTANEOUS_CHOICES,
  ADAPTIVE_UI_CONTRACT_SCHEMA_VERSION,
} from "./constants";
import { clampAllowedActions, type AdaptiveLandscapeDefinition } from "./landscapes";
import {
  adaptiveActionIdSchema,
  adaptiveDensitySchema,
  adaptiveIntensitySchema,
  adaptiveLandscapeIdSchema,
  adaptiveModeSchema,
  clampChoiceLimit,
  computeAdaptiveMetrics,
  type AdaptiveActionId,
  type AdaptiveMode,
  type AdaptiveStateVector,
} from "./model";
import type { AdaptivePolicyEvaluation } from "./policies";
import { freezeAdaptiveValue } from "./guards";
import { migrateV1DerivedMetrics } from "@shared/instructional-safety/compat/v1State";

export const derivedUiContractSchema = z.preprocess((raw) => {
  if (!raw || typeof raw !== "object") return raw;
  const obj = raw as Record<string, unknown>;
  return {
    ...obj,
    schemaVersion: ADAPTIVE_UI_CONTRACT_SCHEMA_VERSION,
    metrics: migrateV1DerivedMetrics(obj.metrics),
  };
}, z.object({
  childId: z.number().int().positive(),
  schemaVersion: z.literal(ADAPTIVE_UI_CONTRACT_SCHEMA_VERSION),
  landscape: adaptiveLandscapeIdSchema,
  interactionDensity: adaptiveDensitySchema,
  sensoryIntensity: adaptiveIntensitySchema,
  allowedActions: z.array(adaptiveActionIdSchema),
  forbiddenActions: z.array(adaptiveActionIdSchema),
  visibleModes: z.array(adaptiveModeSchema),
  /**
   * Choices shown at once in Learn and My World. Never applied on Talk: an AAC board keeps every word in its place
   * (READY-1 §4.3, D-34); Talk adapts through the support level (density, focus, support row) instead.
   */
  maxSimultaneousChoices: z.number().int().min(1).max(ADAPTIVE_MAX_SIMULTANEOUS_CHOICES),
  singleFocus: z.boolean(),
  transitionGate: z.boolean(),
  communicationAlwaysAvailable: z.literal(true),
  audioEnabled: z.boolean(),
  vibrationEnabled: z.boolean(),
  visualFeedbackEnabled: z.boolean(),
  metrics: z.object({
    sessionLoadScore: z.number().min(0).max(1),
    stabilityIndex: z.number().min(0).max(1),
    adaptationConsistencyScore: z.number().min(0).max(1),
    communicationSuccessRate: z.number().min(0).max(1),
    safetyViolationCount: z.number().int().min(0),
  }),
}));
export type DerivedUiContract = z.infer<typeof derivedUiContractSchema>;

const modeActionMap: Record<AdaptiveMode, AdaptiveActionId> = {
  communicate: "communicate",
  prompts: "startPrompts",
  games: "startGames",
};

function selectedChoiceLimit(evaluation: AdaptivePolicyEvaluation, state: AdaptiveStateVector): number {
  const choiceAction = evaluation.resolvedActions.find((action) => action.type === "SET_MAX_SIMULTANEOUS_CHOICES");
  const raw = choiceAction?.type === "SET_MAX_SIMULTANEOUS_CHOICES"
    ? choiceAction.value
    : state.supports.choiceLimitCap;
  return clampChoiceLimit(Math.max(raw, state.supports.choiceLimitCap));
}

function selectedSingleFocus(evaluation: AdaptivePolicyEvaluation): boolean {
  const action = evaluation.resolvedActions.find((item) => item.type === "SET_SINGLE_FOCUS");
  return action?.type === "SET_SINGLE_FOCUS" ? action.value : false;
}

function selectedTransitionGate(evaluation: AdaptivePolicyEvaluation): boolean {
  const action = evaluation.resolvedActions.find((item) => item.type === "SET_TRANSITION_GATING");
  return action?.type === "SET_TRANSITION_GATING" ? action.value : false;
}

function selectedInteractionDensity(
  landscape: AdaptiveLandscapeDefinition,
  evaluation: AdaptivePolicyEvaluation,
  singleFocus: boolean,
): "low" | "medium" | "high" {
  if (singleFocus) return "low";
  const action = evaluation.resolvedActions.find((item) => item.type === "SET_INTERACTION_DENSITY");
  return action?.type === "SET_INTERACTION_DENSITY" ? action.value : landscape.interactionDensity;
}

function selectedSensoryIntensity(
  landscape: AdaptiveLandscapeDefinition,
  evaluation: AdaptivePolicyEvaluation,
): "low" | "medium" | "high" {
  const action = evaluation.resolvedActions.find((item) =>
    item.type === "SET_SENSORY_INTENSITY" && (item.channel === "all" || item.channel === "audio"),
  );
  return action?.type === "SET_SENSORY_INTENSITY" ? action.value : landscape.sensoryIntensity;
}

export function deriveUiContract(args: {
  childId: number;
  state: AdaptiveStateVector;
  landscape: AdaptiveLandscapeDefinition;
  evaluation: AdaptivePolicyEvaluation;
}): DerivedUiContract {
  const maxSimultaneousChoices = selectedChoiceLimit(args.evaluation, args.state);
  const singleFocus = selectedSingleFocus(args.evaluation);
  const transitionGate = selectedTransitionGate(args.evaluation);
  const allowedActions = clampAllowedActions(args.landscape, maxSimultaneousChoices).filter(
    (action, index, list) => list.indexOf(action) === index,
  );
  const visibleModes = (Object.entries(modeActionMap) as Array<[AdaptiveMode, AdaptiveActionId]>)
    .filter(([, action]) => allowedActions.includes(action) && !args.landscape.forbiddenActions.includes(action))
    .map(([mode]) => mode);

  const contract = derivedUiContractSchema.parse({
    childId: args.childId,
    schemaVersion: ADAPTIVE_UI_CONTRACT_SCHEMA_VERSION,
    landscape: args.landscape.id,
    interactionDensity: selectedInteractionDensity(args.landscape, args.evaluation, singleFocus),
    sensoryIntensity: selectedSensoryIntensity(args.landscape, args.evaluation),
    allowedActions,
    forbiddenActions: args.landscape.forbiddenActions,
    visibleModes: singleFocus ? ["communicate"] : visibleModes,
    maxSimultaneousChoices,
    singleFocus,
    transitionGate,
    communicationAlwaysAvailable: true,
    audioEnabled: args.state.supports.audioEnabled,
    vibrationEnabled: args.state.supports.vibrationEnabled,
    visualFeedbackEnabled: args.state.supports.visualFeedbackEnabled,
    metrics: computeAdaptiveMetrics(args.state),
  });

  return freezeAdaptiveValue(contract);
}
