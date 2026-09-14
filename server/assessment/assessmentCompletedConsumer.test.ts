import { describe, expect, it } from "vitest";
import { acknowledgeAssessmentCompleted } from "./assessmentCompletedConsumer";
import { buildAssessmentCompletedOutbox } from "../events/outboxEnvelopes";

describe("acknowledgeAssessmentCompleted", () => {
  it("acks a valid assessment.completed.v1 envelope from outbox builder", () => {
    const { envelope } = buildAssessmentCompletedOutbox({
      id: 42,
      childId: 7,
      supportLevel: 2,
      domainScores: {
        communication: 2,
        social: 2,
        adaptive: 2,
        play: 2,
      },
      completedAt: "2026-09-14T01:00:00.000Z",
    });
    const ack = acknowledgeAssessmentCompleted(envelope);
    expect(ack).toEqual({
      accepted: true,
      eventType: "assessment.completed.v1",
      eventId: envelope.eventId,
      skillAssessmentId: 42,
      childId: 7,
    });
  });
});
