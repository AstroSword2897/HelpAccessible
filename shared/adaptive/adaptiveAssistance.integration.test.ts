import { describe, expect, it } from "vitest";
import { mapStateToLandscape } from "./landscapes";
import { ADAPTIVE_POLICY_RULES, compileAdaptivePolicies, evaluateCompiledPolicies } from "./policies";
import { createAdaptiveStateVector, reduceAdaptiveState } from "./reducer";
import { supportLevelUi } from "./supportLevelUi";
import { deriveUiContract } from "./uiContract";
import type { AdaptiveEventEnvelope } from "./events";

const policies = compileAdaptivePolicies(ADAPTIVE_POLICY_RULES);

function baselineState() {
  return createAdaptiveStateVector({
    soundEnabled: true,
    vibrationEnabled: true,
    visualFeedbackEnabled: true,
    complexityLevel: 2,
    recommendedComplexity: 2,
    assessmentSupportLevel: 2,
    domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
  });
}

function event(
  eventType: "COMMUNICATION_SUCCEEDED" | "SENSORY_OVERLOAD_DETECTED",
): AdaptiveEventEnvelope {
  return eventType === "COMMUNICATION_SUCCEEDED"
    ? {
        eventId: `success-${crypto.randomUUID()}`,
        childId: 1,
        schemaVersion: 2,
        origin: "ui",
        eventType,
        payload: { modality: "aac" },
      }
    : {
        eventId: `overload-${crypto.randomUUID()}`,
        childId: 1,
        schemaVersion: 2,
        origin: "ui",
        eventType,
        payload: { channel: "visual", intensity: 1 },
      };
}

function effectiveLevel(state: ReturnType<typeof baselineState>) {
  const evaluation = evaluateCompiledPolicies(policies, state);
  const landscape = mapStateToLandscape(state, evaluation);
  const contract = deriveUiContract({ childId: 1, state, landscape, evaluation });
  return supportLevelUi(2, {
    interactionDensity: contract.interactionDensity,
    singleFocus: contract.singleFocus,
    transitionGate: contract.transitionGate,
    communicationSuccessRate: contract.metrics.communicationSuccessRate,
    sessionLoadScore: contract.metrics.sessionLoadScore,
    stabilityIndex: contract.metrics.stabilityIndex,
  });
}

describe("adaptive assistance event loop", () => {
  it("fades assistance after sustained successful communication", () => {
    let state = baselineState();
    state = reduceAdaptiveState(state, event("COMMUNICATION_SUCCEEDED"));
    state = reduceAdaptiveState(state, event("COMMUNICATION_SUCCEEDED"));
    state = reduceAdaptiveState(state, event("COMMUNICATION_SUCCEEDED"));

    expect(effectiveLevel(state)).toMatchObject({ level: 1, adaptation: "faded" });
  });

  it("raises assistance when repeated overload reduces stability", () => {
    let state = baselineState();
    state = reduceAdaptiveState(state, event("SENSORY_OVERLOAD_DETECTED"));
    state = reduceAdaptiveState(state, event("SENSORY_OVERLOAD_DETECTED"));

    expect(effectiveLevel(state)).toMatchObject({ level: 3, adaptation: "increased" });
  });
});
