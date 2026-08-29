import { describe, expect, it } from "vitest";
import { ADAPTIVE_EVENT_SCHEMA_VERSION, ADAPTIVE_STATE_SCHEMA_VERSION } from "./constants";
import { createAdaptiveStateVector, reduceAdaptiveState } from "./reducer";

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

describe("adaptive reducer", () => {
  it("derives a frozen versioned baseline state", () => {
    const state = createAdaptiveStateVector({
      soundEnabled: false,
      vibrationEnabled: true,
      visualFeedbackEnabled: false,
      complexityLevel: 3,
      recommendedComplexity: 3,
      assessmentSupportLevel: 3,
      domainScores: {
        communication: 1,
        social: 1,
        adaptive: 1,
        play: 2,
      },
    });

    expect(state.schemaVersion).toBe(ADAPTIVE_STATE_SCHEMA_VERSION);
    expect(state.communicationAccess).toBeCloseTo(1);
    expect(state.sensoryLoad.sound).toBe(0.65);
    expect(state.supports.choiceLimitCap).toBe(2);
    expect(Object.isFrozen(state)).toBe(true);
    expect(Object.isFrozen(state.sensoryLoad)).toBe(true);
    expect(Object.isFrozen(state.supports)).toBe(true);
  });

  it("applies sensory overload without mutating the previous state", () => {
    const current = baselineState();

    const next = reduceAdaptiveState(current, {
      eventId: "adaptive-reducer-overload-01",
      childId: 11,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "SENSORY_OVERLOAD_DETECTED",
      payload: {
        channel: "sound",
        intensity: 0.95,
      },
    });

    expect(current.sensoryLoad.sound).toBe(0.2);
    expect(next.sensoryLoad.sound).toBe(0.95);
    expect(next.regulationStability).toBeLessThan(current.regulationStability);
    expect(next.sessionDemand).toBeGreaterThan(current.sessionDemand);
    expect(Object.isFrozen(next)).toBe(true);
    expect(Object.isFrozen(next.sensoryLoad)).toBe(true);
  });

  it("migrates legacy state.schemaVersion=1 before reducing", () => {
    const current = { ...baselineState(), schemaVersion: 1 as const };

    const next = reduceAdaptiveState(current as ReturnType<typeof baselineState>, {
      eventId: "adaptive-reducer-v1-migrate-01",
      childId: 11,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "BREAK_REQUESTED",
      payload: { source: "play" },
    });

    expect(next.schemaVersion).toBe(ADAPTIVE_STATE_SCHEMA_VERSION);
  });

  it("treats baseline initialization as a no-op transition", () => {
    const current = baselineState();

    const next = reduceAdaptiveState(current, {
      eventId: "adaptive-reducer-baseline-01",
      childId: 11,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "system",
      eventType: "BASELINE_INITIALIZED",
      payload: {},
    });

    expect(next).toEqual(current);
    expect(next.schemaVersion).toBe(ADAPTIVE_STATE_SCHEMA_VERSION);
  });
});
