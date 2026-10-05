import { describe, expect, it } from "vitest";
import {
  applyPlaytimeSessionEvent,
  isActiveEndEvent,
  PLAYTIME_SESSION_EVENTS,
  PLAYTIME_SESSION_STATES,
  type PlaytimeSessionEvent,
  type PlaytimeSessionState,
} from "./playtimeSession";

const ALLOWED: Array<[PlaytimeSessionState, PlaytimeSessionEvent, PlaytimeSessionState]> = [
  ["LOCKED", "recheck_availability", "AVAILABLE"],
  ["LOCKED", "flag_disabled", "LOCKED"],
  ["AVAILABLE", "start", "STARTING"],
  ["AVAILABLE", "flag_disabled", "LOCKED"],
  ["STARTING", "activate", "ACTIVE"],
  ["STARTING", "abandonment", "ENDING"],
  ["STARTING", "timeout", "ENDING"],
  ["STARTING", "predictable_ending", "ENDING"],
  ["STARTING", "flag_disabled", "LOCKED"],
  ["ACTIVE", "completion", "ENDING"],
  ["ACTIVE", "abandonment", "ENDING"],
  ["ACTIVE", "timeout", "ENDING"],
  ["ACTIVE", "predictable_ending", "ENDING"],
  ["ACTIVE", "flag_disabled", "LOCKED"],
  ["ENDING", "finalize", "COMPLETED"],
  ["ENDING", "flag_disabled", "LOCKED"],
  ["COMPLETED", "close", "LOCKED"],
  ["COMPLETED", "flag_disabled", "LOCKED"],
];

describe("applyPlaytimeSessionEvent — exhaustive transition matrix", () => {
  const allowedSet = new Set(ALLOWED.map(([s, e]) => `${s}:${e}`));

  it.each(ALLOWED)("allows %s --%s--> %s", (from, event, to) => {
    expect(applyPlaytimeSessionEvent(from, event)).toEqual({ ok: true, to });
  });

  it("rejects every (state, event) pair not explicitly enumerated", () => {
    const rejected: Array<[PlaytimeSessionState, PlaytimeSessionEvent]> = [];
    for (const state of PLAYTIME_SESSION_STATES) {
      for (const event of PLAYTIME_SESSION_EVENTS) {
        if (!allowedSet.has(`${state}:${event}`)) {
          rejected.push([state, event]);
        }
      }
    }
    // Sanity: the matrix actually found impossible transitions to check (not vacuously true).
    expect(rejected.length).toBeGreaterThan(0);
    for (const [state, event] of rejected) {
      expect(applyPlaytimeSessionEvent(state, event)).toEqual({ ok: false });
    }
  });

  it("covers every declared state and event at least once in the allow-list", () => {
    const seenStates = new Set(ALLOWED.map(([s]) => s));
    const seenEvents = new Set(ALLOWED.flatMap(([, e]) => [e]));
    for (const s of PLAYTIME_SESSION_STATES) expect(seenStates.has(s)).toBe(true);
    for (const e of PLAYTIME_SESSION_EVENTS) expect(seenEvents.has(e)).toBe(true);
  });
});

describe("isActiveEndEvent", () => {
  it("is true for exactly the 4 session-ending triggers", () => {
    expect(isActiveEndEvent("completion")).toBe(true);
    expect(isActiveEndEvent("abandonment")).toBe(true);
    expect(isActiveEndEvent("timeout")).toBe(true);
    expect(isActiveEndEvent("predictable_ending")).toBe(true);
  });

  it("is false for non-ending events", () => {
    expect(isActiveEndEvent("start")).toBe(false);
    expect(isActiveEndEvent("activate")).toBe(false);
    expect(isActiveEndEvent("finalize")).toBe(false);
    expect(isActiveEndEvent("close")).toBe(false);
    expect(isActiveEndEvent("recheck_availability")).toBe(false);
    expect(isActiveEndEvent("flag_disabled")).toBe(false);
  });
});
