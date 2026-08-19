import { describe, expect, it } from "vitest";
import { ADAPTIVE_LANDSCAPES } from "@shared/adaptive/landscapes";
import { deriveUiContract } from "@shared/adaptive/uiContract";
import { createAdaptiveStateVector } from "@shared/adaptive/reducer";
import { compileAdaptivePolicies, evaluateCompiledPolicies, ADAPTIVE_POLICY_RULES } from "@shared/adaptive/policies";
import { evaluateInterventionRecommendations } from "@shared/behavior/interventionRules";
import type { DetectedPattern } from "@shared/behavior/patternTaxonomy";

describe("phase 0 invariants", () => {
  it("never forbids communicate", () => {
    for (const landscape of Object.values(ADAPTIVE_LANDSCAPES)) {
      expect(landscape.allowedActions).toContain("communicate");
      expect(landscape.forbiddenActions.includes("communicate")).toBe(false);
    }
  });

  it("keeps communicationAlwaysAvailable on derived contracts", () => {
    const compiled = compileAdaptivePolicies(ADAPTIVE_POLICY_RULES);
    const state = createAdaptiveStateVector({
      soundEnabled: true,
      vibrationEnabled: true,
      visualFeedbackEnabled: true,
      complexityLevel: 1,
    });
    const evaluation = evaluateCompiledPolicies(compiled, state);
    const contract = deriveUiContract({
      childId: 1,
      state,
      landscape: ADAPTIVE_LANDSCAPES.MINIMAL_OVERLOAD,
      evaluation,
    });
    expect(contract.communicationAlwaysAvailable).toBe(true);
    expect(contract.visibleModes).toContain("communicate");
  });

  it("emits zero recs for INTERACTION_DATA_GAP", () => {
    const pattern: DetectedPattern = {
      patternId: "INTERACTION_DATA_GAP",
      severity: "info",
      confidence: 0.75,
      title: "Tablet and ABC logs do not overlap in this window",
      summary: "Behavior logs and tablet taps do not overlap in this window.",
      evidence: { windowDays: 28, count: 3 },
    };
    const { recommendations } = evaluateInterventionRecommendations({ patterns: [pattern] });
    expect(recommendations).toEqual([]);
  });
});
