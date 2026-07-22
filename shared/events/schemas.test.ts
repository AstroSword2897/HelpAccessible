import { describe, expect, it } from "vitest";
import {
  AUXEL_EVENT_TYPES,
  auxelEventSchema,
  isAuxelEventType,
  parseAuxelEvent,
  safeParseAuxelEvent,
} from "./schemas";

const SAMPLE_ID = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";

describe("auxel event schemas", () => {
  it("lists the three v1 event types", () => {
    expect(AUXEL_EVENT_TYPES).toEqual([
      "communication_tap.logged.v1",
      "behavior_event.created.v1",
      "crisis.fired.v1",
    ]);
    expect(isAuxelEventType("behavior_event.created.v1")).toBe(true);
    expect(isAuxelEventType("behavior_event.created.v2")).toBe(false);
  });

  it("accepts behavior_event.created.v1 with observedBehavior", () => {
    const event = parseAuxelEvent({
      type: "behavior_event.created.v1",
      eventId: SAMPLE_ID,
      occurredAt: "2026-07-22T20:00:00.000Z",
      childId: 35,
      payload: {
        behaviorEventId: 12,
        severity: "medium",
        antecedent: "Transition to car",
        observedBehavior: "Crying",
        consequence: "Caregiver offered break",
      },
    });
    expect(event.type).toBe("behavior_event.created.v1");
    if (event.type === "behavior_event.created.v1") {
      expect(event.payload.observedBehavior).toBe("Crying");
    }
