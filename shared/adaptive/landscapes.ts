import { z } from "zod";
import {
  ADAPTIVE_LANDSCAPE_SCHEMA_VERSION,
  ADAPTIVE_MAX_SIMULTANEOUS_CHOICES,
  ADAPTIVE_THRESHOLDS,
} from "./constants";
import {
  adaptiveActionIdSchema,
  adaptiveDensitySchema,
  adaptiveIntensitySchema,
  adaptiveLandscapeIdSchema,
  adaptiveStateVectorSchema,
  type AdaptiveActionId,
  type AdaptiveLandscapeId,
  type AdaptiveStateVector,
} from "./model";
import type { AdaptivePolicyEvaluation } from "./policies";
import { freezeAdaptiveValue } from "./guards";

export const adaptiveLandscapeDefinitionSchema = z.object({
  id: adaptiveLandscapeIdSchema,
  schemaVersion: z.literal(ADAPTIVE_LANDSCAPE_SCHEMA_VERSION),
  interactionDensity: adaptiveDensitySchema,
  sensoryIntensity: adaptiveIntensitySchema,
  allowedActions: z.array(adaptiveActionIdSchema),
  forbiddenActions: z.array(adaptiveActionIdSchema),
  transitionRules: z.array(
    z.object({
      to: adaptiveLandscapeIdSchema,
      requiresTransitionGate: z.boolean().default(false),
    }),
  ),
});
export type AdaptiveLandscapeDefinition = z.infer<typeof adaptiveLandscapeDefinitionSchema>;

export const ADAPTIVE_LANDSCAPES: Record<AdaptiveLandscapeId, AdaptiveLandscapeDefinition> = {
  CALM_REGULATION: {
    id: "CALM_REGULATION",
    schemaVersion: ADAPTIVE_LANDSCAPE_SCHEMA_VERSION,
    interactionDensity: "low",
    sensoryIntensity: "low",
    allowedActions: ["communicate", "playVoice", "openAsl", "exitRegulationMode"],
    forbiddenActions: ["startPrompts", "startGames"],
    transitionRules: [
      { to: "ADAPTIVE_DEFAULT", requiresTransitionGate: true },
      { to: "STRUCTURED_AAC", requiresTransitionGate: true },
    ],
  },
  STRUCTURED_AAC: {
    id: "STRUCTURED_AAC",
    schemaVersion: ADAPTIVE_LANDSCAPE_SCHEMA_VERSION,
    interactionDensity: "low",
    sensoryIntensity: "medium",
    allowedActions: ["communicate", "playVoice", "openAsl", "enterRegulationMode"],
    forbiddenActions: ["startGames"],
    transitionRules: [
      { to: "CALM_REGULATION", requiresTransitionGate: false },
      { to: "ADAPTIVE_DEFAULT", requiresTransitionGate: true },
    ],
  },
  FOCUSED_LEARNING: {
    id: "FOCUSED_LEARNING",
    schemaVersion: ADAPTIVE_LANDSCAPE_SCHEMA_VERSION,
    interactionDensity: "medium",
    sensoryIntensity: "medium",
    allowedActions: ["communicate", "playVoice", "openAsl", "startPrompts", "startGames", "enterRegulationMode"],
    forbiddenActions: [],
    transitionRules: [
      { to: "CALM_REGULATION", requiresTransitionGate: false },
      { to: "ADAPTIVE_DEFAULT", requiresTransitionGate: false },
    ],
  },
  MINIMAL_OVERLOAD: {
    id: "MINIMAL_OVERLOAD",
    schemaVersion: ADAPTIVE_LANDSCAPE_SCHEMA_VERSION,
    interactionDensity: "low",
    sensoryIntensity: "low",
    allowedActions: ["communicate", "playVoice", "exitRegulationMode"],
    forbiddenActions: ["startPrompts", "startGames", "openAsl"],
    transitionRules: [{ to: "CALM_REGULATION", requiresTransitionGate: true }],
  },
  ADAPTIVE_DEFAULT: {
    id: "ADAPTIVE_DEFAULT",
    schemaVersion: ADAPTIVE_LANDSCAPE_SCHEMA_VERSION,
    interactionDensity: "medium",
    sensoryIntensity: "medium",
    allowedActions: ["communicate", "playVoice", "openAsl", "startPrompts", "startGames", "enterRegulationMode"],
    forbiddenActions: [],
    transitionRules: [
      { to: "CALM_REGULATION", requiresTransitionGate: false },
      { to: "FOCUSED_LEARNING", requiresTransitionGate: false },
      { to: "STRUCTURED_AAC", requiresTransitionGate: false },
    ],
  },
};

function hasPolicyLandscapeSelection(evaluation: AdaptivePolicyEvaluation): AdaptiveLandscapeId | null {
  const selected = evaluation.resolvedActions.find((action) => action.type === "SELECT_LANDSCAPE");
  return selected?.type === "SELECT_LANDSCAPE" ? selected.landscape : null;
}

export function mapStateToLandscape(
  stateInput: AdaptiveStateVector,
  evaluation: AdaptivePolicyEvaluation,
): AdaptiveLandscapeDefinition {
  const state = adaptiveStateVectorSchema.parse(stateInput);
  const selectedByPolicy = hasPolicyLandscapeSelection(evaluation);

  let landscapeId: AdaptiveLandscapeId;
  if (
    state.regulationStability < ADAPTIVE_THRESHOLDS.regulationCritical ||
    state.sensoryLoad.sound >= ADAPTIVE_THRESHOLDS.sensoryCritical ||
    state.sensoryLoad.visual >= ADAPTIVE_THRESHOLDS.sensoryCritical
  ) {
    landscapeId = "MINIMAL_OVERLOAD";
  } else if (
    state.regulationStability < ADAPTIVE_THRESHOLDS.regulationLow ||
    state.transitionReadiness < ADAPTIVE_THRESHOLDS.transitionLow
  ) {
    landscapeId = "CALM_REGULATION";
  } else if (selectedByPolicy) {
    landscapeId = selectedByPolicy;
  } else if (state.communicationAccess < ADAPTIVE_THRESHOLDS.communicationCritical) {
    landscapeId = "STRUCTURED_AAC";
  } else if (
    state.sessionDemand < ADAPTIVE_THRESHOLDS.sessionDemandLow &&
    state.cognitiveProcessingSpeed >= 0.55
  ) {
    landscapeId = "FOCUSED_LEARNING";
  } else {
    landscapeId = "ADAPTIVE_DEFAULT";
  }

  return freezeAdaptiveValue(
    adaptiveLandscapeDefinitionSchema.parse(ADAPTIVE_LANDSCAPES[landscapeId]),
  );
}

export function clampAllowedActions(
  definition: AdaptiveLandscapeDefinition,
  maxChoices: number,
): AdaptiveActionId[] {
  const cap = Math.max(1, Math.min(ADAPTIVE_MAX_SIMULTANEOUS_CHOICES, maxChoices));
  // Mode tabs (Learn/Play) must not be squeezed out by secondary actions under the choice cap.
  const modeActions = (["startPrompts", "startGames"] as const).filter(
    (action) =>
      definition.allowedActions.includes(action) && !definition.forbiddenActions.includes(action),
  );
  const secondary = definition.allowedActions.filter(
    (action) => action !== "communicate" && action !== "startPrompts" && action !== "startGames",
  );
  const prioritized: AdaptiveActionId[] = ["communicate", ...modeActions, ...secondary];
  const unique = prioritized.filter((action, index, list) => list.indexOf(action) === index);
  return unique.slice(0, cap);
}
