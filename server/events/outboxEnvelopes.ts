import { randomUUID } from "crypto";
import type {
  BehaviorEvent,
  CrisisEvent,
  InsertOutboxEvent,
  TabletEvent,
} from "@shared/schema";
import type { AuxelEvent } from "@shared/events/schemas";
import {
  assertAssessmentCompletedNoShadowLeakage,
  parseAuxelEvent,
} from "@shared/events/schemas";

function occurredAtIso(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value);
  return d.toISOString();
}

export function buildBehaviorCreatedOutbox(row: BehaviorEvent): {
  envelope: AuxelEvent;
  insert: InsertOutboxEvent;
} {
  const eventId = randomUUID();
  const envelope: AuxelEvent = {
    type: "behavior_event.created.v1",
    eventId,
    occurredAt: occurredAtIso(row.occurredAt as Date),
    childId: row.childId,
    payload: {
      behaviorEventId: row.id,
      severity: row.severity,
      antecedent: row.antecedent,
      observedBehavior: row.behavior,
      consequence: row.consequence,
    },
  };
  return {
    envelope,
    insert: {
      eventId,
      aggregateType: "behavior_event",
      aggregateId: String(row.id),
      eventType: envelope.type,
      payload: envelope as unknown as Record<string, unknown>,
    },
  };
}

export function buildCommunicationTapOutbox(row: TabletEvent): {
  envelope: AuxelEvent;
  insert: InsertOutboxEvent;
} {
  const eventId = randomUUID();
  const p = (row.payload ?? {}) as Record<string, unknown>;
  const boardId = typeof p.boardId === "string" ? p.boardId : "";
  const tileId = typeof p.tileId === "string" ? p.tileId : "";
  const speakText =
    typeof p.speakText === "string"
      ? p.speakText
      : typeof p.text === "string"
        ? p.text
        : undefined;
  const tileKind =
    typeof p.tileKind === "string"
      ? p.tileKind
      : typeof p.kind === "string"
        ? p.kind
        : undefined;
  const page = typeof p.page === "number" ? p.page : undefined;

  const envelope: AuxelEvent = {
    type: "communication_tap.logged.v1",
    eventId,
    occurredAt: occurredAtIso(row.occurredAt as Date),
    childId: row.childId,
    payload: {
      tabletEventId: row.id,
      clientEventId: row.clientEventId,
      boardId: boardId || "unknown",
      tileId: tileId || "unknown",
      ...(speakText !== undefined ? { speakText } : {}),
      ...(tileKind !== undefined ? { tileKind } : {}),
      ...(page !== undefined ? { page } : {}),
    },
  };
  return {
    envelope,
    insert: {
      eventId,
      aggregateType: "tablet_event",
      aggregateId: String(row.id),
      eventType: envelope.type,
      payload: envelope as unknown as Record<string, unknown>,
    },
  };
}

export function buildCrisisFiredOutbox(row: CrisisEvent): {
  envelope: AuxelEvent;
  insert: InsertOutboxEvent;
} {
  const eventId = randomUUID();
  const envelope: AuxelEvent = {
    type: "crisis.fired.v1",
    eventId,
    occurredAt: occurredAtIso(row.firedAt as Date),
    childId: row.childId,
    payload: {
      crisisEventId: row.id,
      triggerType: row.triggerType,
      severity: row.severity,
      triggerPayload: (row.triggerPayload ?? {}) as Record<string, unknown>,
    },
  };
  return {
    envelope,
    insert: {
      eventId,
      aggregateType: "crisis_event",
      aggregateId: String(row.id),
      eventType: envelope.type,
      payload: envelope as unknown as Record<string, unknown>,
    },
  };
}

type AssessmentCompletedSource = {
  id: number;
  childId: number;
  supportLevel: 1 | 2 | 3;
  /** null = area not scored (skill check v2). */
  domainScores: {
    communication: number | null;
    social: number | null;
    adaptive: number | null;
    play: number | null;
    physical?: number | null;
    advanced?: number | null;
  };
  completedAt: Date | string;
};

export function buildAssessmentCompletedOutbox(row: AssessmentCompletedSource): {
  envelope: AuxelEvent;
  insert: InsertOutboxEvent;
} {
  const eventId = randomUUID();
  const completedAt = occurredAtIso(row.completedAt);
  const envelope: AuxelEvent = {
    type: "assessment.completed.v1",
    eventId,
    occurredAt: completedAt,
    childId: row.childId,
    payload: {
      skillAssessmentId: row.id,
      supportLevel: row.supportLevel,
      domainScores: row.domainScores,
      completedAt,
    },
  };
  assertAssessmentCompletedNoShadowLeakage(envelope);
  parseAuxelEvent(envelope);
  return {
    envelope,
    insert: {
      eventId,
      aggregateType: "skill_assessment",
      aggregateId: String(row.id),
      eventType: envelope.type,
      payload: envelope as unknown as Record<string, unknown>,
    },
  };
}
