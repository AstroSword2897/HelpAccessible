/**
 * Consumer stub for assessment.completed.v1 (AUX-89 / P2).
 * Acknowledges a validated envelope; real mlplatform wiring is out of scope.
 */
import type { AssessmentCompletedV1 } from "@shared/events/schemas";
import { assertAssessmentCompletedNoShadowLeakage, parseAuxelEvent } from "@shared/events/schemas";

export type AssessmentCompletedAck = {
  accepted: true;
  eventType: "assessment.completed.v1";
  eventId: string;
  skillAssessmentId: number;
  childId: number;
};

export function acknowledgeAssessmentCompleted(raw: unknown): AssessmentCompletedAck {
  const parsed = parseAuxelEvent(raw);
  if (parsed.type !== "assessment.completed.v1") {
    throw new Error(`expected assessment.completed.v1, got ${parsed.type}`);
  }
  assertAssessmentCompletedNoShadowLeakage(parsed);
  const event = parsed as AssessmentCompletedV1;
  return {
    accepted: true,
    eventType: "assessment.completed.v1",
    eventId: event.eventId,
    skillAssessmentId: event.payload.skillAssessmentId,
    childId: event.childId,
  };
}
