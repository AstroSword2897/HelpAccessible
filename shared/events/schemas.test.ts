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
  it("lists the four v1 event types", () => {
    expect(AUXEL_EVENT_TYPES).toEqual([
      "communication_tap.logged.v1",
      "behavior_event.created.v1",
      "crisis.fired.v1",
      "assessment.completed.v1",
    ]);
    expect(isAuxelEventType("behavior_event.created.v1")).toBe(true);
    expect(isAuxelEventType("assessment.completed.v1")).toBe(true);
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
  });

  it("rejects behavior payload that uses bare behavior instead of observedBehavior", () => {
    const result = safeParseAuxelEvent({
      type: "behavior_event.created.v1",
      eventId: SAMPLE_ID,
      occurredAt: "2026-07-22T20:00:00.000Z",
      childId: 35,
      payload: {
        behaviorEventId: 12,
        severity: "medium",
        antecedent: "a",
        behavior: "Crying",
        consequence: "c",
      },
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing eventId", () => {
    const result = safeParseAuxelEvent({
      type: "crisis.fired.v1",
      occurredAt: "2026-07-22T20:00:00.000Z",
      childId: 1,
      payload: {
        crisisEventId: 1,
        triggerType: "caregiver_sos",
        severity: "urgent",
        triggerPayload: {},
      },
    });
    expect(result.success).toBe(false);
  });

  it("accepts communication_tap.logged.v1 and crisis.fired.v1", () => {
    expect(
      auxelEventSchema.safeParse({
        type: "communication_tap.logged.v1",
        eventId: SAMPLE_ID,
        occurredAt: "2026-07-22T20:00:00.000Z",
        childId: 2,
        payload: {
          tabletEventId: 9,
          clientEventId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
          boardId: "feelings",
          tileId: "happy",
          speakText: "I feel happy",
          tileKind: "phrase",
        },
      }).success,
    ).toBe(true);

    expect(
      auxelEventSchema.safeParse({
        type: "crisis.fired.v1",
        eventId: SAMPLE_ID,
        occurredAt: "2026-07-22T20:00:00.000Z",
        childId: 2,
        payload: {
          crisisEventId: 3,
          triggerType: "child_safety_signal",
          severity: "critical",
          triggerPayload: { tileId: "help" },
        },
      }).success,
    ).toBe(true);
  });

  it("accepts assessment.completed.v1 and rejects shadow/theta fields", () => {
    const ok = {
      type: "assessment.completed.v1" as const,
      eventId: SAMPLE_ID,
      occurredAt: "2026-09-14T01:00:00.000Z",
      childId: 7,
      payload: {
        skillAssessmentId: 99,
        supportLevel: 2 as const,
        domainScores: {
          communication: 2,
          social: 2,
          adaptive: 2,
          play: 2,
        },
        completedAt: "2026-09-14T01:00:00.000Z",
      },
    };
    expect(parseAuxelEvent(ok).type).toBe("assessment.completed.v1");

    const withTheta = {
      ...ok,
      payload: { ...ok.payload, theta: 0.5 },
    };
    expect(safeParseAuxelEvent(withTheta).success).toBe(false);

    const withShadow = {
      ...ok,
      payload: { ...ok.payload, shadowSupportLevel: 2 },
    };
    const shadowResult = safeParseAuxelEvent(withShadow);
    // .strict() on payload rejects unknown keys at Zod layer
    expect(shadowResult.success).toBe(false);
  });
});
