import { z } from "zod";
import {
  ADAPTIVE_LANDSCAPE_SCHEMA_VERSION,
  ADAPTIVE_MAX_SIMULTANEOUS_CHOICES,
} from "./constants";
import {
  adaptiveActionIdSchema,
  adaptiveDensitySchema,
  adaptiveIntensitySchema,
  adaptiveLandscapeIdSchema,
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

/**
 * Landscape is assigned only from committed `SELECT_LANDSCAPE` actions.
 * Heuristic CALM / STRUCTURED_AAC / FOCUSED_LEARNING / MINIMAL_OVERLOAD
 * branches live in `landscapeHeuristicCandidates` and must pass `evaluate`/`commit`.
 */
export function mapStateToLandscape(
  _stateInput: AdaptiveStateVector,
  evaluation: AdaptivePolicyEvaluation,
): AdaptiveLandscapeDefinition {
  const selectedByPolicy = hasPolicyLandscapeSelection(evaluation);
  const landscapeId: AdaptiveLandscapeId = selectedByPolicy ?? "ADAPTIVE_DEFAULT";
  return freezeAdaptiveValue(
    adaptiveLandscapeDefinitionSchema.parse(ADAPTIVE_LANDSCAPES[landscapeId]),
  );
}

export function clampAllowedActions(
  definition: AdaptiveLandscapeDefinition,
  maxChoices: number,
): AdaptiveActionId[] {
  const cap = Math.max(1, Math.min(ADAPTIVE_MAX_SIMULTANEOUS_CHOICES, maxChoices));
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
