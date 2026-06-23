import { describe, expect, it } from "vitest";
import { api } from "./routes";

describe("adaptive route contracts", () => {
  it("accepts a canonical adaptive event envelope", () => {
    const parsed = api.adaptive.applyEvent.input.parse({
      eventId: "adaptive-contract-evt-01",
      childId: 12,
      schemaVersion: 1,
      origin: "ui",
      eventType: "MODE_SWITCH_REQUESTED",
      payload: {
        mode: "games",
      },
    });

    expect(parsed.eventType).toBe("MODE_SWITCH_REQUESTED");
    expect(parsed.payload.mode).toBe("games");
  });

  it("requires snapshot, ui contract, and audit in the read model response", () => {
    const parsed = api.adaptive.getState.responses[200].parse({
      snapshot: {
        childId: 12,
        schemaVersion: 1,
        sequenceNumber: 0,
        state: {
          schemaVersion: 1,
          communicationAccess: 0.3,
          regulationStability: 0.8,
          sensoryLoad: {
            sound: 0.2,
            visual: 0.2,
            haptic: 0.2,
          },
          cognitiveProcessingSpeed: 0.5,
          executiveFunctionSupportNeed: 0.7,
          interactionTolerance: 0.6,
          transitionReadiness: 0.7,
          sessionDemand: 0.2,
          supports: {
            audioEnabled: true,
            vibrationEnabled: true,
            visualFeedbackEnabled: true,
            choiceLimitCap: 4,
          },
        },
        lastEventId: "baseline-12",
        lastEventType: "BASELINE_INITIALIZED",
        createdAtMs: 1_717_000_000_000,
      },
      uiContract: {
        childId: 12,
        schemaVersion: 1,
        landscape: "ADAPTIVE_DEFAULT",
        interactionDensity: "medium",
        sensoryIntensity: "medium",
        allowedActions: ["communicate", "playVoice", "startPrompts", "startGames"],
        forbiddenActions: [],
        visibleModes: ["communicate", "prompts", "games"],
        maxSimultaneousChoices: 4,
        singleFocus: false,
        transitionGate: false,
        communicationAlwaysAvailable: true,
        audioEnabled: true,
        vibrationEnabled: true,
        visualFeedbackEnabled: true,
        metrics: {
          cognitiveLoadScore: 0.4,
          stabilityIndex: 0.7,
          adaptationConsistencyScore: 0.6,
          communicationSuccessRate: 0.3,
          safetyViolationCount: 0,
        },
      },
      audit: null,
    });

    expect(parsed.snapshot.childId).toBe(12);
    expect(parsed.uiContract.communicationAlwaysAvailable).toBe(true);
  });
});
