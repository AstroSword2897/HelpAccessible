import { describe, expect, it } from "vitest";
import { ADAPTIVE_LANDSCAPES, clampAllowedActions, mapStateToLandscape } from "./landscapes";
import { ADAPTIVE_POLICY_RULES, compileAdaptivePolicies, evaluateCompiledPolicies } from "./policies";
import { createAdaptiveStateVector } from "./reducer";
import { deriveUiContract } from "./uiContract";

const compiledPolicies = compileAdaptivePolicies(ADAPTIVE_POLICY_RULES);

function baselineState() {
  return createAdaptiveStateVector({
    soundEnabled: true,
    vibrationEnabled: true,
    visualFeedbackEnabled: true,
    complexityLevel: 2,
    recommendedComplexity: 2,
    assessmentSupportLevel: 2,
    domainScores: {
      communication: 2,
      social: 2,
      adaptive: 2,
      play: 2,
    },
  });
}

describe("adaptive landscapes", () => {
  it("defines communicate as an allowed action for every landscape", () => {
    for (const definition of Object.values(ADAPTIVE_LANDSCAPES)) {
      expect(definition.allowedActions).toContain("communicate");
    }
  });

  it("exposes a regulation exit path in regulation landscapes", () => {
    expect(ADAPTIVE_LANDSCAPES.CALM_REGULATION.allowedActions).toContain("exitRegulationMode");
    expect(ADAPTIVE_LANDSCAPES.MINIMAL_OVERLOAD.allowedActions).toContain("exitRegulationMode");
  });

  it("keeps low-stability contracts single-focus with communicate-only visible modes", () => {
    const state = {
      ...baselineState(),
      regulationStability: 0.2,
      transitionReadiness: 0.2,
    };
    const evaluation = evaluateCompiledPolicies(compiledPolicies, state);
    const landscape = mapStateToLandscape(state, evaluation);
    const contract = deriveUiContract({
      childId: 7,
      state,
      landscape,
      evaluation,
    });

    expect(contract.singleFocus).toBe(true);
    expect(contract.visibleModes).toEqual(["communicate"]);
    expect(contract.allowedActions).toContain("communicate");
    expect(contract.visibleModes).toContain("communicate");
    expect(contract.maxSimultaneousChoices).toBe(3); // the state's choiceLimitCap
  });

  it("keeps Learn/Play mode actions under the choice cap for ADAPTIVE_DEFAULT", () => {
    const clamped = clampAllowedActions(ADAPTIVE_LANDSCAPES.ADAPTIVE_DEFAULT, 4);
    expect(clamped).toContain("communicate");
    expect(clamped).toContain("startPrompts");
    expect(clamped).toContain("startGames");
  });

  it("applies runtime interaction-density policies to the UI contract", () => {
    const state = {
      ...baselineState(),
      presentationPacePreset: 0.2,
    };
    const evaluation = evaluateCompiledPolicies(compiledPolicies, state);
    const landscape = mapStateToLandscape(state, evaluation);
    const contract = deriveUiContract({ childId: 7, state, landscape, evaluation });

    expect(evaluation.resolvedActions).toContainEqual({
      type: "SET_INTERACTION_DENSITY",
      value: "low",
    });
    expect(contract.interactionDensity).toBe("low");
  });
});
