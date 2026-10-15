import { describe, expect, it } from "vitest";
import { ADAPTIVE_EVENT_SCHEMA_VERSION, ADAPTIVE_STATE_SCHEMA_VERSION } from "./constants";
import { ADAPTIVE_POLICY_RULES, compileAdaptivePolicies } from "./policies";
import { replayAdaptiveEventStream } from "./replay";
import { createAdaptiveStateVector } from "./reducer";

const compiledPolicies = compileAdaptivePolicies(ADAPTIVE_POLICY_RULES);

function baselineSnapshot() {
  const state = createAdaptiveStateVector({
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

  return {
    childId: 5,
    schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
    sequenceNumber: 0,
    state,
    lastEventId: "baseline-5",
    lastEventType: "BASELINE_INITIALIZED" as const,
    createdAtMs: 1_717_000_000_000,
  };
}

const eventStream = [
  {
    eventId: "adaptive-replay-evt-01",
    childId: 5,
    schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
    origin: "ui" as const,
    eventType: "PROMPT_STARTED" as const,
    payload: { promptKind: "lesson" as const },
    sequenceNumber: 1,
    serverTimestampMs: 1_717_000_000_100,
  },
  {
    eventId: "adaptive-replay-evt-02",
    childId: 5,
    schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
    origin: "ui" as const,
    eventType: "PROMPT_COMPLETED" as const,
    payload: { correct: true, responseTimeMs: 9_000 },
    sequenceNumber: 2,
    serverTimestampMs: 1_717_000_000_200,
  },
];

describe("adaptive replay", () => {
  it("replays the same stream to the same snapshot, evaluation, and UI contract", () => {
    const baseline = baselineSnapshot();

    const first = replayAdaptiveEventStream({
      initialSnapshot: baseline,
      events: eventStream,
      compiledPolicyEngine: compiledPolicies,
    });
    const second = replayAdaptiveEventStream({
      initialSnapshot: baseline,
      events: eventStream,
      compiledPolicyEngine: compiledPolicies,
    });

    expect(first).toEqual(second);
    expect(first.finalSnapshot.sequenceNumber).toBe(2);
    expect(first.evaluation.trace).toEqual(second.evaluation.trace);
  });

  it("does not increase action complexity under overload replay", () => {
    const baseline = baselineSnapshot();

    const replay = replayAdaptiveEventStream({
      initialSnapshot: baseline,
      events: [
        {
          eventId: "adaptive-replay-overload-01",
          childId: 5,
          schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
          origin: "ui",
          eventType: "SENSORY_OVERLOAD_DETECTED",
          payload: { channel: "sound", intensity: 0.95 },
          sequenceNumber: 1,
          serverTimestampMs: 1_717_000_000_300,
        },
      ],
      compiledPolicyEngine: compiledPolicies,
    });

    expect(replay.landscapeId).toBe("MINIMAL_OVERLOAD");
    expect(replay.uiContract.maxSimultaneousChoices).toBe(3); // overload keeps the baseline cap, never raises it
    expect(replay.uiContract.visibleModes).toEqual(["communicate"]);
    expect(replay.uiContract.allowedActions).not.toContain("startPrompts");
  });
});
