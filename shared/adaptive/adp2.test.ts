import { describe, expect, it } from "vitest";
import {
  ADAPTIVE_UNSCORED_PLACEHOLDER,
  computeAdaptiveMetrics,
  deriveAdaptiveStateFromBaseline,
  reconcileAdaptiveStateWithBaseline,
  type AdaptiveBaselineInput,
  type AdaptiveStateVector,
} from "./model";
import { reduceAdaptiveState } from "./reducer";
import { ADAPTIVE_POLICY_RULES, compileAdaptivePolicies, evaluateCompiledPolicies } from "./policies";
import { landscapeHeuristicCandidates } from "@shared/instructional-safety/gate";
import type { AdaptiveEventEnvelope } from "./events";

// ADP-2 (docs/backlog/ADP-2-baseline-direction-unscored-reconcile.md), owner decisions 2026-12-21.
const TOLERANCE = 1e-9;
const ALL_ANSWERED = { communication: 2, social: 2, adaptive: 2, play: 2 } as const;

function baseline(domainScores: AdaptiveBaselineInput["domainScores"], extra: Partial<AdaptiveBaselineInput> = {}) {
  return { complexityLevel: 2, assessmentSupportLevel: 2, domainScores, ...extra } as AdaptiveBaselineInput;
}

let eventId = 0;
function event(eventType: string, payload: Record<string, unknown> = {}): AdaptiveEventEnvelope {
  eventId += 1;
  const defaults: Record<string, Record<string, unknown>> = {
    COMMUNICATION_SUCCEEDED: { modality: "aac" },
    VOICE_PLAYBACK_REQUESTED: { provider: "browser" },
    PROMPT_COMPLETED: { responseTimeMs: 1000 },
  };
  return {
    eventId: `adp2-evt-${String(eventId).padStart(4, "0")}`,
    childId: 1,
    schemaVersion: 1,
    origin: "system",
    eventType,
    payload: { ...defaults[eventType], ...payload },
  } as AdaptiveEventEnvelope;
}

describe("ADP-2 §3.1 score direction: a limited answer gives a low value", () => {
  const cases: Array<[1 | 2 | 3, number, number]> = [
    // [score, access/stability/tolerance, executive support need]
    [1, 1 / 3, 1],
    [2, 2 / 3, 2 / 3],
    [3, 1, 1 / 3],
  ];
  for (const [score, rising, need] of cases) {
    it(`score ${score} -> access/stability/tolerance ${rising.toFixed(3)}, executive need ${need.toFixed(3)}`, () => {
      const state = deriveAdaptiveStateFromBaseline(
        baseline({ communication: score, social: score, adaptive: score, play: score }),
      );
      expect(state.communicationAccess).toBeCloseTo(rising, 9);
      expect(state.regulationStability).toBeCloseTo(rising, 9);
      expect(state.interactionTolerance).toBeCloseTo(rising, 9);
      expect(state.executiveFunctionSupportNeed).toBeCloseTo(need, 9);
      expect(state.unscoredFields).toBeUndefined();
    });
  }

  it("each domain drives only its own field", () => {
    const state = deriveAdaptiveStateFromBaseline(baseline({ communication: 1, social: 3, adaptive: 3, play: 2 }));
    expect(state.communicationAccess).toBeCloseTo(1 / 3, 9);
    expect(state.regulationStability).toBeCloseTo(1, 9);
    expect(state.executiveFunctionSupportNeed).toBeCloseTo(1 / 3, 9);
    expect(state.interactionTolerance).toBeCloseTo(2 / 3, 9);
  });
});

describe("ADP-2 §3.2 an unanswered domain is a placeholder that nothing acts on", () => {
  it("uses the placeholder and lists the field as unscored", () => {
    const state = deriveAdaptiveStateFromBaseline(baseline({ communication: 3, adaptive: 1 }));
    expect(ADAPTIVE_UNSCORED_PLACEHOLDER).toBe(0.5);
    expect(state.regulationStability).toBe(ADAPTIVE_UNSCORED_PLACEHOLDER);
    expect(state.interactionTolerance).toBe(ADAPTIVE_UNSCORED_PLACEHOLDER);
    expect(state.unscoredFields).toEqual(["regulationStability", "interactionTolerance"]);
    expect(state.communicationAccess).toBeCloseTo(1, 9);
    expect(state.executiveFunctionSupportNeed).toBeCloseTo(1, 9);
  });

  it("no domains at all: every assessed field is unscored", () => {
    const state = deriveAdaptiveStateFromBaseline(baseline(undefined));
    expect(state.unscoredFields).toEqual([
      "communicationAccess",
      "regulationStability",
      "executiveFunctionSupportNeed",
      "interactionTolerance",
    ]);
  });

  it("a policy on an unscored field does not fire, and its trace says unscored", () => {
    const engine = compileAdaptivePolicies([
      {
        ...ADAPTIVE_POLICY_RULES.find((rule) => rule.id === "default-structured-aac")!,
        // A test rule that would fire on the placeholder value.
        all: [{ path: "communicationAccess", operator: "<", value: 0.9 }],
      },
    ]);
    const answered = deriveAdaptiveStateFromBaseline(baseline({ ...ALL_ANSWERED }));
    const unanswered = deriveAdaptiveStateFromBaseline(baseline({ social: 2, adaptive: 2, play: 2 }));

    expect(evaluateCompiledPolicies(engine, answered).matchedRuleIds).toEqual(["default-structured-aac"]);
    const evaluation = evaluateCompiledPolicies(engine, unanswered);
    expect(evaluation.matchedRuleIds).toEqual([]);
    expect(evaluation.resolvedActions).toEqual([]);
    expect(evaluation.trace).toEqual([
      expect.objectContaining({ ruleId: "default-structured-aac", matched: false, applied: false, reason: "unscored" }),
    ]);
  });

  it("the landscape heuristics skip unscored fields", () => {
    const low = { ...deriveAdaptiveStateFromBaseline(baseline(undefined)), communicationAccess: 0.1, regulationStability: 0.1 };
    const lowScored = { ...low, unscoredFields: undefined } as AdaptiveStateVector;
    expect(landscapeHeuristicCandidates(lowScored).map((c) => c.actionId)).toContain("heuristic-minimal-overload");
    const ids = landscapeHeuristicCandidates(low as AdaptiveStateVector).map((c) => c.actionId);
    expect(ids).not.toContain("heuristic-minimal-overload");
    expect(ids).not.toContain("heuristic-structured-aac");
  });

  it("help-level metrics leave unscored terms out", () => {
    const state = deriveAdaptiveStateFromBaseline(baseline({ adaptive: 2 }));
    const metrics = computeAdaptiveMetrics(state);
    expect(metrics.communicationSuccessRate).toBe(0.5);
    // stabilityIndex: only transitionReadiness (support level 2 -> 2/3) is scored.
    expect(metrics.stabilityIndex).toBeCloseTo(state.transitionReadiness, 9);
    const sessionLoad = (state.sessionDemand + state.executiveFunctionSupportNeed + (1 - state.presentationPacePreset)) / 3;
    expect(metrics.sessionLoadScore).toBeCloseTo(sessionLoad, 9);
    // adaptationConsistency: communicationAccess and regulationStability are unscored.
    expect(metrics.adaptationConsistencyScore).toBeCloseTo(1 - sessionLoad, 9);
  });

  it("an unscored field's value is never used, whatever it holds", () => {
    const state = { ...deriveAdaptiveStateFromBaseline(baseline(undefined)), communicationAccess: 0.1 } as AdaptiveStateVector;
    expect(computeAdaptiveMetrics(state).communicationSuccessRate).toBe(0.5);
  });

  it("an event that changes an unscored field makes it real data", () => {
    const start = deriveAdaptiveStateFromBaseline(baseline(undefined));
    const next = reduceAdaptiveState(start, event("COMMUNICATION_SUCCEEDED", {}));
    expect(next.communicationAccess).toBeCloseTo(0.58, 9);
    expect(next.regulationStability).toBeCloseTo(0.53, 9);
    expect(next.unscoredFields).toEqual(["executiveFunctionSupportNeed", "interactionTolerance"]);
  });

  it("an event that leaves the unscored fields alone keeps them unscored", () => {
    const start = deriveAdaptiveStateFromBaseline(baseline(undefined));
    const next = reduceAdaptiveState(start, event("VOICE_PLAYBACK_REQUESTED", {}));
    expect(next.unscoredFields).toEqual(start.unscoredFields);
  });

  it("when the last unscored field becomes real, the list is removed", () => {
    const start = deriveAdaptiveStateFromBaseline(baseline({ ...ALL_ANSWERED, social: undefined }));
    const next = reduceAdaptiveState(start, event("COMMUNICATION_SUCCEEDED", {}));
    expect(next.unscoredFields).toBeUndefined();
  });
});

describe("ADP-2 §3.3 reconcile keeps Talk gains and drops Playtime changes", () => {
  it("COMMUNICATION_SUCCEEDED records the gain it actually applied", () => {
    const start = deriveAdaptiveStateFromBaseline(baseline({ ...ALL_ANSWERED }));
    const next = reduceAdaptiveState(start, event("COMMUNICATION_SUCCEEDED", { count: 3 }));
    expect(next.aacCommunicationGain).toBeCloseTo(0.24, 9);
    const capped = reduceAdaptiveState(next, event("COMMUNICATION_SUCCEEDED", { count: 50 }));
    // Clamped at 1: only the change that happened is recorded.
    expect(capped.communicationAccess).toBe(1);
    expect(capped.aacCommunicationGain).toBeCloseTo(1 - start.communicationAccess, 9);
  });

  it("Playtime changes do not count as Talk gains", () => {
    const start = deriveAdaptiveStateFromBaseline(baseline({ ...ALL_ANSWERED }));
    const next = reduceAdaptiveState(start, event("PROMPT_COMPLETED", { correct: true }));
    expect(next.communicationAccess).toBeCloseTo(start.communicationAccess + 0.02, 9);
    expect(next.aacCommunicationGain ?? 0).toBe(0);
  });

  it("new assessment + Talk gain; Playtime change dropped", () => {
    let state = deriveAdaptiveStateFromBaseline(baseline({ ...ALL_ANSWERED, communication: 1 }));
    state = reduceAdaptiveState(state, event("COMMUNICATION_SUCCEEDED", { count: 2 }));
    state = reduceAdaptiveState(state, event("PROMPT_COMPLETED", { correct: true }));
    state = reduceAdaptiveState(state, event("PROMPT_COMPLETED", { correct: true }));
    const reconciled = reconcileAdaptiveStateWithBaseline(state, baseline({ ...ALL_ANSWERED, communication: 2 }));
    expect(reconciled.communicationAccess).toBeCloseTo(2 / 3 + 0.16, 9);
    expect(reconciled.aacCommunicationGain).toBeCloseTo(0.16, 9);
  });

  it("the sum is clamped to 1", () => {
    let state = deriveAdaptiveStateFromBaseline(baseline({ ...ALL_ANSWERED, communication: 1 }));
    state = reduceAdaptiveState(state, event("COMMUNICATION_SUCCEEDED", { count: 5 }));
    const reconciled = reconcileAdaptiveStateWithBaseline(state, baseline({ ...ALL_ANSWERED, communication: 3 }));
    expect(reconciled.communicationAccess).toBe(1);
  });

  it("communication unscored in the new baseline: placeholder plus gain, scored once there is a gain", () => {
    let state = deriveAdaptiveStateFromBaseline(baseline({ ...ALL_ANSWERED }));
    const noGain = reconcileAdaptiveStateWithBaseline(state, baseline({ social: 2, adaptive: 2, play: 2 }));
    expect(noGain.communicationAccess).toBe(0.5);
    expect(noGain.unscoredFields).toEqual(["communicationAccess"]);

    state = reduceAdaptiveState(state, event("COMMUNICATION_SUCCEEDED", {}));
    const withGain = reconcileAdaptiveStateWithBaseline(state, baseline({ social: 2, adaptive: 2, play: 2 }));
    expect(withGain.communicationAccess).toBeCloseTo(0.58, 9);
    expect(withGain.unscoredFields).toBeUndefined();
  });

  it("live regulation and tolerance are kept; placeholders take the new baseline", () => {
    let state = deriveAdaptiveStateFromBaseline(baseline({ communication: 2, adaptive: 2 }));
    expect(state.unscoredFields).toEqual(["regulationStability", "interactionTolerance"]);
    // GAME_COMPLETED changes regulationStability only, so it becomes live; tolerance stays a placeholder.
    state = reduceAdaptiveState(state, event("GAME_COMPLETED", { correct: true }));
    expect(state.unscoredFields).toEqual(["interactionTolerance"]);

    const reconciled = reconcileAdaptiveStateWithBaseline(state, baseline({ ...ALL_ANSWERED, social: 1, play: 3 }));
    expect(reconciled.regulationStability).toBeCloseTo(0.53, 9);
    expect(reconciled.interactionTolerance).toBeCloseTo(1, 9);
    expect(reconciled.unscoredFields).toBeUndefined();

    const stillUnanswered = reconcileAdaptiveStateWithBaseline(state, baseline({ communication: 2, adaptive: 2 }));
    expect(stillUnanswered.interactionTolerance).toBe(0.5);
    expect(stillUnanswered.unscoredFields).toEqual(["interactionTolerance"]);
  });

  it("executive support need follows the new baseline and is unscored when unanswered", () => {
    const state = deriveAdaptiveStateFromBaseline(baseline({ ...ALL_ANSWERED }));
    const answered = reconcileAdaptiveStateWithBaseline(state, baseline({ ...ALL_ANSWERED, adaptive: 1 }));
    expect(answered.executiveFunctionSupportNeed).toBeCloseTo(1, 9);
    const unanswered = reconcileAdaptiveStateWithBaseline(state, baseline({ ...ALL_ANSWERED, adaptive: undefined }));
    expect(unanswered.executiveFunctionSupportNeed).toBe(0.5);
    expect(unanswered.unscoredFields).toEqual(["executiveFunctionSupportNeed"]);
  });

  it("is reproducible and leaves its inputs unchanged", () => {
    let state = deriveAdaptiveStateFromBaseline(baseline({ communication: 1 }));
    state = reduceAdaptiveState(state, event("COMMUNICATION_SUCCEEDED", { count: 2 }));
    const before = JSON.stringify(state);
    const input = baseline({ communication: 3, social: 1 });
    const inputBefore = JSON.stringify(input);
    const first = reconcileAdaptiveStateWithBaseline(state, input);
    const second = reconcileAdaptiveStateWithBaseline(state, input);
    expect(first).toEqual(second);
    expect(JSON.stringify(state)).toBe(before);
    expect(JSON.stringify(input)).toBe(inputBefore);
  });
});

describe("ADP-2 §3.4 an overload reading only raises sensory load", () => {
  function withSound(value: number): AdaptiveStateVector {
    const state = deriveAdaptiveStateFromBaseline(baseline({ ...ALL_ANSWERED }));
    return { ...state, sensoryLoad: { ...state.sensoryLoad, sound: value } };
  }

  it("a lower reading leaves the channel where it is", () => {
    const next = reduceAdaptiveState(withSound(0.85), event("SENSORY_OVERLOAD_DETECTED", { channel: "sound", intensity: 0.35 }));
    expect(next.sensoryLoad.sound).toBe(0.85);
  });

  it("a higher reading raises the channel to the reading", () => {
    const next = reduceAdaptiveState(withSound(0.35), event("SENSORY_OVERLOAD_DETECTED", { channel: "sound", intensity: 0.85 }));
    expect(next.sensoryLoad.sound).toBe(0.85);
  });

  it("the regulation, tolerance and demand changes still scale with the reading", () => {
    const start = withSound(0.9);
    const next = reduceAdaptiveState(start, event("SENSORY_OVERLOAD_DETECTED", { channel: "sound", intensity: 0.5 }));
    expect(Math.abs(next.regulationStability - (start.regulationStability - 0.1))).toBeLessThan(TOLERANCE);
    expect(Math.abs(next.interactionTolerance - (start.interactionTolerance - 0.075))).toBeLessThan(TOLERANCE);
    expect(Math.abs(next.sessionDemand - (start.sessionDemand + 0.05))).toBeLessThan(TOLERANCE);
  });
});
