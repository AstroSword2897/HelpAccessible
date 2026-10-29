import { describe, expect, it } from "vitest";
import { deriveAdaptiveStateFromBaseline, reconcileAdaptiveStateWithBaseline } from "./model";
import { createAdaptiveStateVector } from "./reducer";

describe("reconcileAdaptiveStateWithBaseline", () => {
  it("refreshes config-driven fields while preserving live session demand", () => {
    const baseline = {
      complexityLevel: 1,
      recommendedComplexity: 1,
      assessmentSupportLevel: 3,
      soundEnabled: true,
      vibrationEnabled: true,
      visualFeedbackEnabled: true,
      domainScores: { communication: 1, social: 1, adaptive: 1, play: 1 },
    };
    const fromBaseline = createAdaptiveStateVector(baseline);
    const live = {
      ...fromBaseline,
      sessionDemand: 0.82,
      regulationStability: 0.35,
      interactionTolerance: 0.4,
      presentationPacePreset: 0.9,
      supports: { ...fromBaseline.supports, choiceLimitCap: 4 },
    };

    const reconciled = reconcileAdaptiveStateWithBaseline(live, {
      ...baseline,
      recommendedComplexity: 1,
      complexityLevel: 1,
    });

    expect(reconciled.sessionDemand).toBe(0.82);
    expect(reconciled.regulationStability).toBe(0.35);
    expect(reconciled.presentationPacePreset).toBeCloseTo(
      deriveAdaptiveStateFromBaseline(baseline).presentationPacePreset,
      2,
    );
    // #260: the choice limit is config-driven (5 - assessed support level), so it is refreshed from the baseline,
    // not kept from the live state. Before #260 the derived value happened to equal the live 4.
    expect(reconciled.supports.choiceLimitCap).toBe(deriveAdaptiveStateFromBaseline(baseline).supports.choiceLimitCap);
  });
});
