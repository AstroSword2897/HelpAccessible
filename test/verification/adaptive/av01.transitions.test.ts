/**
 * AV-01 state transitions (docs/verification/AV-01-adaptive-state.md §3.1): every event type, from every controlled
 * state, against the independent reference.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { reduceAdaptiveState } from "@shared/adaptive/reducer";
import type { AdaptiveEventEnvelope } from "@shared/adaptive/events";
import type { AdaptiveStateVector } from "@shared/adaptive/model";
import { referenceReduce } from "./referenceReducer";
import {
  ADP_001_STATE,
  EVENT_CASES,
  INVALID_EVENTS,
  INVALID_STATES,
  STATES,
  TOLERANCE,
  V1_STATE,
  differences,
  envelope,
  isDeepFrozen,
  scalars,
} from "./cases";

const clone = <T>(v: T): T => structuredClone(v);
const ALL_CASES = Object.entries(EVENT_CASES).flatMap(([type, cases]) => cases.map((c) => ({ type, ...c })));
const ALL_STATES = Object.entries(STATES);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AV-01 every event type is covered", () => {
  it("the registry has all 16 event types the schema accepts", () => {
    expect(Object.keys(EVENT_CASES)).toHaveLength(16);
  });
});

describe.each(ALL_STATES)("AV-01 transitions from %s", (_name, state) => {
  it.each(ALL_CASES.map((c) => [`${c.type} (${c.label})`, c.event] as const))(
    "%s matches the reference, stays in range, and is deterministic, unmutated and frozen",
    (_label, event) => {
      const stateBefore = clone(state);
      const eventBefore = clone(event);
      const random = vi.spyOn(Math, "random");
      const now = vi.spyOn(Date, "now");

      const actual = reduceAdaptiveState(state, event);
      const again = reduceAdaptiveState(state, event);

      expect(differences(actual, referenceReduce(state, event)), "ADP-REQ-01..16 versus the reference").toEqual([]);
      for (const [field, value] of Object.entries(scalars(actual))) {
        expect(value >= 0 && value <= 1, `ADP-REQ-20 ${field}=${value}`).toBe(true);
      }
      expect(again, "ADP-REQ-24 determinism").toEqual(actual);
      expect(random, "ADP-REQ-24 no randomness").not.toHaveBeenCalled();
      expect(now, "ADP-REQ-24 no clock").not.toHaveBeenCalled();
      expect(state, "ADP-REQ-23 input state unchanged").toEqual(stateBefore);
      expect(event, "ADP-REQ-23 event unchanged").toEqual(eventBefore);
      expect(isDeepFrozen(actual), "ADP-REQ-23 output frozen").toBe(true);
      expect(actual.schemaVersion).toBe(2);
    },
  );
});

describe("AV-01 ADP-REQ-27 the owner's ADP-001 example", () => {
  it("one success gives 0.48, 0.53 and sensory 0.25 / 0.35 / 0.15", () => {
    const out = reduceAdaptiveState(ADP_001_STATE, envelope("COMMUNICATION_SUCCEEDED", { modality: "aac" }));
    const expected = { communicationAccess: 0.48, regulationStability: 0.53, sound: 0.25, visual: 0.35, haptic: 0.15 };
    const actual = { communicationAccess: out.communicationAccess, regulationStability: out.regulationStability, ...out.sensoryLoad };
    for (const [k, v] of Object.entries(expected)) expect(Math.abs(actual[k as keyof typeof actual] - v), k).toBeLessThanOrEqual(TOLERANCE);
  });

  it("count 3 gives 0.64, 0.59 and sensory 0.15 / 0.25 / 0.05", () => {
    const out = reduceAdaptiveState(ADP_001_STATE, envelope("COMMUNICATION_SUCCEEDED", { modality: "aac", count: 3 }));
    const expected = { communicationAccess: 0.64, regulationStability: 0.59, sound: 0.15, visual: 0.25, haptic: 0.05 };
    const actual = { communicationAccess: out.communicationAccess, regulationStability: out.regulationStability, ...out.sensoryLoad };
    for (const [k, v] of Object.entries(expected)) expect(Math.abs(actual[k as keyof typeof actual] - v), k).toBeLessThanOrEqual(TOLERANCE);
  });
});

describe("AV-01 ADP-REQ-26 count is N successes in a row", () => {
  const single = envelope("COMMUNICATION_SUCCEEDED", { modality: "aac" });
  it.each(ALL_STATES)("from %s, count N equals N single events for every N from 1 to 50", (_name, state) => {
    let stepwise: AdaptiveStateVector = state;
    for (let n = 1; n <= 50; n += 1) {
      stepwise = reduceAdaptiveState(stepwise, single);
      const grouped = reduceAdaptiveState(state, envelope("COMMUNICATION_SUCCEEDED", { modality: "aac", count: n }));
      expect(differences(grouped, stepwise), `count ${n}`).toEqual([]);
    }
  });

  it("no count is the same as count 1", () => {
    for (const [, state] of ALL_STATES) {
      expect(reduceAdaptiveState(state, single)).toEqual(
        reduceAdaptiveState(state, envelope("COMMUNICATION_SUCCEEDED", { modality: "aac", count: 1 })),
      );
    }
  });
});

describe("AV-01 ADP-REQ-21 invalid events are refused", () => {
  it.each(INVALID_EVENTS.map((c) => [c.label, c.event] as const))("%s throws", (_label, event) => {
    expect(() => reduceAdaptiveState(ADP_001_STATE, event as AdaptiveEventEnvelope)).toThrow();
  });
});

describe("AV-01 ADP-REQ-22 invalid input states are refused", () => {
  const event = envelope("SESSION_STARTED", {});
  it.each(INVALID_STATES.map((c) => [c.label, c.state] as const))("%s throws", (_label, state) => {
    expect(() => reduceAdaptiveState(state as AdaptiveStateVector, event)).toThrow();
  });
});

describe("AV-01 ADP-REQ-25 v1 states are migrated first", () => {
  it("a v1 state with cognitiveProcessingSpeed reduces like the same v2 state with presentationPacePreset", () => {
    const event = envelope("PROMPT_STARTED", { promptKind: "lesson" });
    const fromV1 = reduceAdaptiveState(V1_STATE as AdaptiveStateVector, event);
    const v2 = { ...ADP_001_STATE, presentationPacePreset: 0.6 };
    expect(fromV1.schemaVersion).toBe(2);
    expect(fromV1.presentationPacePreset).toBe(0.6);
    expect(differences(fromV1, referenceReduce(v2, event))).toEqual([]);
  });
});
