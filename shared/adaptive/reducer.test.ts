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
    // ADP-2 §3.1: communication 1 ("Limited / rarely") is low access; adaptive 1 is a high support need.
    expect(state.communicationAccess).toBeCloseTo(1 / 3);
    expect(state.executiveFunctionSupportNeed).toBeCloseTo(1);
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

  // 2026-10-28: help must be able to go down as well as up (docs/ADAPTIVE_UI_NOTES.md, "Help must be able to go up and
  // down"). Before this, sensory load never came down and every Talk tap added to session demand.
  // READY-1 §4.1: the tablet groups a burst of successes into one event; the state must be exactly the same.
  describe("grouped communication successes", () => {
    let k = 0;
    const success = (count?: number) =>
      ({
        eventId: `evt-grouped-${++k}`,
        childId: 1,
        schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
        origin: "ui",
        eventType: "COMMUNICATION_SUCCEEDED",
        payload: { modality: "aac", ...(count === undefined ? {} : { count }) },
      }) as never;
    const sensory = (intensity: number) =>
      ({ eventId: `evt-grouped-${++k}`, childId: 1, schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION, origin: "ui", eventType: "SENSORY_OVERLOAD_DETECTED", payload: { channel: "sound", intensity } }) as never;

    it("one event of N equals N single events, from many starting states and for every N up to 50", () => {
      for (const intensity of [0, 0.3, 0.6, 0.85, 1]) {
        const start = reduceAdaptiveState(baselineState(), sensory(intensity));
        for (let n = 1; n <= 50; n++) {
          let singles = start;
          for (let i = 0; i < n; i++) singles = reduceAdaptiveState(singles, success());
          expect(reduceAdaptiveState(start, success(n))).toEqual(singles);
        }
      }
    });

    it("count 1 is the same as no count, and a count outside 1–50 is refused", () => {
      const start = baselineState();
      expect(reduceAdaptiveState(start, success(1))).toEqual(reduceAdaptiveState(start, success()));
      expect(() => reduceAdaptiveState(start, success(0))).toThrow();
      expect(() => reduceAdaptiveState(start, success(51))).toThrow();
    });
  });

  describe("help can come back down", () => {
    let n = 0;
    const ev = (eventType: string, payload: Record<string, unknown> = {}) =>
      ({ eventId: `evt-decay-${++n}`, childId: 1, schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION, origin: "ui", eventType, payload }) as never;
    const overloaded = () =>
      reduceAdaptiveState(baselineState(), ev("SENSORY_OVERLOAD_DETECTED", { channel: "sound", intensity: 0.9 }));

    it("a child's own communication does not add session demand", () => {
      const start = baselineState();
      let s = start;
      for (let i = 0; i < 20; i++) {
        s = reduceAdaptiveState(s, ev("COMMUNICATION_SUCCEEDED", { modality: "aac" }));
        s = reduceAdaptiveState(s, ev("VOICE_PLAYBACK_REQUESTED", { provider: "browser" }));
      }
      expect(s.sessionDemand).toBeCloseTo(start.sessionDemand, 5);
    });

    it("finishing a calm break lowers sensory load by 0.3", () => {
      const s = reduceAdaptiveState(overloaded(), ev("REGULATION_EXIT_REQUESTED"));
      expect(s.sensoryLoad.sound).toBeCloseTo(0.6, 5);
    });

    it("a new session lowers sensory load by 0.3 and resets demand", () => {
      const s = reduceAdaptiveState(overloaded(), ev("SESSION_STARTED"));
      expect(s.sensoryLoad.sound).toBeCloseTo(0.6, 5);
      expect(s.sessionDemand).toBeCloseTo(0.2, 5);
    });

    it("calm communication lowers sensory load a little each time, never below 0", () => {
      let s = overloaded();
      for (let i = 0; i < 4; i++) s = reduceAdaptiveState(s, ev("COMMUNICATION_SUCCEEDED", { modality: "aac" }));
      expect(s.sensoryLoad.sound).toBeCloseTo(0.7, 5);
      for (let i = 0; i < 40; i++) s = reduceAdaptiveState(s, ev("COMMUNICATION_SUCCEEDED", { modality: "aac" }));
      expect(s.sensoryLoad.sound).toBe(0);
    });

    it("a new sensory signal raises it again (help still increases on a real signal)", () => {
      const settled = reduceAdaptiveState(overloaded(), ev("SESSION_STARTED"));
      const again = reduceAdaptiveState(settled, ev("SENSORY_OVERLOAD_DETECTED", { channel: "sound", intensity: 0.9 }));
      expect(again.sensoryLoad.sound).toBeCloseTo(0.9, 5);
    });
  });
});
