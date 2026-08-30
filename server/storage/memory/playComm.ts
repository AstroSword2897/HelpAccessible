import type {
  CommunicationMessageRow,
  FunctionalSupportEventRow,
  FunctionalSupportPlanRow,
  PartnerResponseEventRow,
  RepairEventRow,
} from "@shared/schema";
import { assertNoBannedPlayCommFields } from "@shared/learn-and-play/play-comm/bannedFields";
import type { MemoryStorage } from "../MemoryStorage";

function assertInsertPayload(value: unknown, label: string): void {
  assertNoBannedPlayCommFields(value, label);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export async function upsertPlayCommDraft(
  store: MemoryStorage,
  input: {
    id: string;
    childId: number;
    sessionId: string;
    deviceId: string;
    segments: CommunicationMessageRow["segments"];
    outputMode: CommunicationMessageRow["outputMode"];
    childConfirmed: boolean;
  },
): Promise<CommunicationMessageRow> {
  assertInsertPayload(input, "communication_messages");
  const existing = store.playCommMessages.find((row) => row.id === input.id);
  if (existing) {
    if (existing.childId !== input.childId) {
      throw Object.assign(new Error("Message belongs to another child"), { status: 403 });
    }
    if (existing.status !== "draft") {
      throw Object.assign(new Error("Draft cannot be updated"), { status: 409 });
    }
    existing.sessionId = input.sessionId;
    existing.deviceId = input.deviceId;
    existing.segments = clone(input.segments);
    existing.childConfirmed = input.childConfirmed;
    existing.outputMode = input.outputMode;
    existing.updatedAt = new Date();
    return clone(existing);
  }
  const created: CommunicationMessageRow = {
    id: input.id,
    childId: input.childId,
    sessionId: input.sessionId,
    deviceId: input.deviceId,
    segments: clone(input.segments),
    childConfirmed: input.childConfirmed,
    outputMode: input.outputMode,
    status: "draft",
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  store.playCommMessages.unshift(created);
  return clone(created);
}

export async function getPlayCommMessage(
  store: MemoryStorage,
  id: string,
): Promise<CommunicationMessageRow | undefined> {
  const row = store.playCommMessages.find((item) => item.id === id);
  return row ? clone(row) : undefined;
}

export async function sendPlayCommMessage(
  store: MemoryStorage,
  id: string,
): Promise<CommunicationMessageRow | undefined> {
  const existing = store.playCommMessages.find((row) => row.id === id);
  if (!existing || existing.status !== "draft") return undefined;
  existing.status = "sent";
  existing.childConfirmed = true;
  existing.updatedAt = new Date();
  return clone(existing);
}

export async function deletePlayCommDraft(
  store: MemoryStorage,
  id: string,
): Promise<CommunicationMessageRow | undefined> {
  const index = store.playCommMessages.findIndex((row) => row.id === id && row.status === "draft");
  if (index < 0) return undefined;
  const [removed] = store.playCommMessages.splice(index, 1);
  return removed ? clone(removed) : undefined;
}

export async function insertFunctionalSupportEvent(
  store: MemoryStorage,
  row: {
    childId: number;
    sessionId: string;
    contextId?: string | null;
    responseId: string;
    modality: string;
    initiatedBy: "child" | "partner_assisted";
    occurredAt: Date;
  },
): Promise<FunctionalSupportEventRow> {
  assertInsertPayload(row, "functional_support_events");
  const created: FunctionalSupportEventRow = {
    id: store.nextFunctionalSupportEventId++,
    childId: row.childId,
    sessionId: row.sessionId,
    contextId: row.contextId ?? null,
    responseId: row.responseId,
    modality: row.modality,
    initiatedBy: row.initiatedBy,
    occurredAt: row.occurredAt,
    createdAt: new Date(),
  };
  store.functionalSupportEvents.unshift(created);
  return clone(created);
}

export async function getFunctionalSupportEvent(
  store: MemoryStorage,
  id: number,
): Promise<FunctionalSupportEventRow | undefined> {
  const row = store.functionalSupportEvents.find((item) => item.id === id);
  return row ? clone(row) : undefined;
}

export async function insertPartnerResponseEvent(
  store: MemoryStorage,
  row: {
    functionalSupportEventId: number;
    actionId: string;
    recordedBy: "caregiver" | "teacher" | "clinician";
    occurredAt: Date;
  },
): Promise<PartnerResponseEventRow> {
  assertInsertPayload(row, "partner_response_events");
  const created: PartnerResponseEventRow = {
    id: store.nextPartnerResponseEventId++,
    functionalSupportEventId: row.functionalSupportEventId,
    actionId: row.actionId,
    recordedBy: row.recordedBy,
    occurredAt: row.occurredAt,
    createdAt: new Date(),
  };
  store.partnerResponseEvents.unshift(created);
  return clone(created);
}

export async function listFunctionalSupportEvents(
  store: MemoryStorage,
  childId: number,
  options?: { since?: Date },
): Promise<FunctionalSupportEventRow[]> {
  return store.functionalSupportEvents
    .filter(
      (row) => row.childId === childId && (options?.since == null || row.occurredAt >= options.since),
    )
    .map(clone)
    .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
}

export async function listRepairEvents(
  store: MemoryStorage,
  childId: number,
  options?: { since?: Date },
): Promise<RepairEventRow[]> {
  return store.repairEvents
    .filter(
      (row) => row.childId === childId && (options?.since == null || row.occurredAt >= options.since),
    )
    .map(clone)
    .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
}

export async function insertRepairEvent(
  store: MemoryStorage,
  row: {
    actionId: string;
    childId: number;
    sessionId: string;
    priorMessageId?: string | null;
    newSegmentId?: string | null;
    occurredAt: Date;
  },
): Promise<RepairEventRow> {
  assertInsertPayload(row, "repair_events");
  const created: RepairEventRow = {
    id: store.nextRepairEventId++,
    actionId: row.actionId,
    childId: row.childId,
    sessionId: row.sessionId,
    priorMessageId: row.priorMessageId ?? null,
    newSegmentId: row.newSegmentId ?? null,
    occurredAt: row.occurredAt,
    createdAt: new Date(),
  };
  store.repairEvents.unshift(created);
  return clone(created);
}

export async function listFunctionalSupportPlans(
  store: MemoryStorage,
  childId: number,
): Promise<FunctionalSupportPlanRow[]> {
  return store.functionalSupportPlans.filter((row) => row.childId === childId).map(clone);
}

export async function getFunctionalSupportPlan(
  store: MemoryStorage,
  id: string,
): Promise<FunctionalSupportPlanRow | undefined> {
  const row = store.functionalSupportPlans.find((item) => item.id === id);
  return row ? clone(row) : undefined;
}

export async function upsertFunctionalSupportPlan(
  store: MemoryStorage,
  row: {
    id: string;
    childId: number;
    context: FunctionalSupportPlanRow["context"];
    label: string;
    selectedBy: FunctionalSupportPlanRow["selectedBy"];
    reviewedBy: string[];
    reviewedAt: Date;
    nextReviewAt: Date;
    approvedResponses: FunctionalSupportPlanRow["approvedResponses"];
    preventionSupports: string[];
    partnerNotes?: string | null;
    safetyNotes?: string | null;
    established: boolean;
  },
): Promise<FunctionalSupportPlanRow> {
  assertInsertPayload(row, "functional_support_plans");
  const existing = store.functionalSupportPlans.find((item) => item.id === row.id);
  if (existing) {
    if (existing.childId !== row.childId) {
      throw Object.assign(new Error("Plan belongs to another child"), { status: 403 });
    }
    existing.context = row.context;
    existing.label = row.label;
    existing.selectedBy = row.selectedBy;
    existing.reviewedBy = [...row.reviewedBy];
    existing.reviewedAt = row.reviewedAt;
    existing.nextReviewAt = row.nextReviewAt;
    existing.approvedResponses = clone(row.approvedResponses);
    existing.preventionSupports = [...row.preventionSupports];
    existing.partnerNotes = row.partnerNotes ?? null;
    existing.safetyNotes = row.safetyNotes ?? null;
    existing.established = row.established;
    existing.updatedAt = new Date();
    return clone(existing);
  }
  const created: FunctionalSupportPlanRow = {
    id: row.id,
    childId: row.childId,
    context: row.context,
    label: row.label,
    selectedBy: row.selectedBy,
    reviewedBy: [...row.reviewedBy],
    reviewedAt: row.reviewedAt,
    nextReviewAt: row.nextReviewAt,
    approvedResponses: clone(row.approvedResponses),
    preventionSupports: [...row.preventionSupports],
    partnerNotes: row.partnerNotes ?? null,
    safetyNotes: row.safetyNotes ?? null,
    established: row.established,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  store.functionalSupportPlans.unshift(created);
  return clone(created);
}
