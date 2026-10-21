/**
 * AUX-124 / P6 — inventory of complexity/support levels 1–3 for UI contracts.
 */
import { ADAPTIVE_LANDSCAPES } from "./landscapes";
import { deriveAdaptiveStateFromBaseline } from "./model";
import {
  ADAPTIVE_POLICY_RULES,
  compileAdaptivePolicies,
  evaluateCompiledPolicies,
} from "./policies";
import { deriveUiContract } from "./uiContract";

const compiledPolicies = compileAdaptivePolicies(ADAPTIVE_POLICY_RULES);

export type L123InventoryRow = {
  level: 1 | 2 | 3;
  recommendedComplexity: 1 | 2 | 3;
  choiceLimitCap: number;
  maxSimultaneousChoices: number;
  presentationPacePreset: number;
  communicateAvailable: boolean;
  visibleModesIncludesCommunicate: boolean;
};

function baselineForLevel(level: 1 | 2 | 3) {
  const recommendedComplexity = (4 - level) as 1 | 2 | 3;
  return {
    complexityLevel: recommendedComplexity,
    recommendedComplexity,
    assessmentSupportLevel: level,
    soundEnabled: true,
    vibrationEnabled: false,
    visualFeedbackEnabled: true,
    domainScores: {
      communication: 2,
      social: 2,
      adaptive: 2,
      play: 2,
    },
  };
}

export function inventoryRowForLevel(level: 1 | 2 | 3, childId = 1): L123InventoryRow {
  const state = deriveAdaptiveStateFromBaseline(baselineForLevel(level));
  const landscape = ADAPTIVE_LANDSCAPES.ADAPTIVE_DEFAULT;
  const evaluation = evaluateCompiledPolicies(compiledPolicies, state);
  const contract = deriveUiContract({ childId, state, landscape, evaluation });
  return {
    level,
    recommendedComplexity: baselineForLevel(level).recommendedComplexity,
    choiceLimitCap: state.supports.choiceLimitCap,
    maxSimultaneousChoices: contract.maxSimultaneousChoices,
    presentationPacePreset: state.presentationPacePreset,
    communicateAvailable:
      contract.communicationAlwaysAvailable === true &&
      (contract.allowedActions.includes("communicate") ||
        contract.visibleModes.includes("communicate")),
    visibleModesIncludesCommunicate: contract.visibleModes.includes("communicate"),
  };
}

export function buildL123Inventory(): L123InventoryRow[] {
  return [1, 2, 3].map((level) => inventoryRowForLevel(level as 1 | 2 | 3));
}

/** Degraded: MINIMAL_OVERLOAD must still keep Talk/communicate path. */
export function inventoryDegradedForLevel(level: 1 | 2 | 3, childId = 1) {
  const state = deriveAdaptiveStateFromBaseline(baselineForLevel(level));
  const landscape = ADAPTIVE_LANDSCAPES.MINIMAL_OVERLOAD;
  const evaluation = evaluateCompiledPolicies(compiledPolicies, state);
  const contract = deriveUiContract({ childId, state, landscape, evaluation });
  return {
    level,
    landscape: landscape.id,
    communicationAlwaysAvailable: contract.communicationAlwaysAvailable,
    communicateInAllowed: contract.allowedActions.includes("communicate"),
    visibleModes: [...contract.visibleModes],
  };
}
