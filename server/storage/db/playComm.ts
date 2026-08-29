import { and, desc, eq, gte } from "drizzle-orm";
import { db } from "../../db";
import {
  communicationMessages,
  functionalSupportEvents,
  functionalSupportPlans,
  partnerResponseEvents,
  repairEvents,
  type CommunicationMessageRow,
  type FunctionalSupportEventRow,
  type FunctionalSupportPlanRow,
  type PartnerResponseEventRow,
  type RepairEventRow,
} from "@shared/schema";
import { assertNoBannedPlayCommFields } from "@shared/learn-and-play/play-comm/bannedFields";

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

function assertInsertPayload(value: unknown, label: string): void {
  assertNoBannedPlayCommFields(value, label);
}

export async function upsertPlayCommDraft(input: {
  id: string;
  childId: number;
  sessionId: string;
  deviceId: string;
  segments: CommunicationMessageRow["segments"];
  outputMode: CommunicationMessageRow["outputMode"];
  childConfirmed: boolean;
}): Promise<CommunicationMessageRow> {
  assertInsertPayload(input, "communication_messages");
  const database = requireDatabase();
  const now = new Date();
  const existing = await getPlayCommMessage(input.id);
  if (existing) {
    if (existing.childId !== input.childId) {
      throw Object.assign(new Error("Message belongs to another child"), { status: 403 });
    }
    if (existing.status !== "draft") {
      throw Object.assign(new Error("Draft cannot be updated"), { status: 409 });
    }
    const [row] = await database
      .update(communicationMessages)
      .set({
        sessionId: input.sessionId,
        deviceId: input.deviceId,
        segments: input.segments,
        childConfirmed: input.childConfirmed,
        outputMode: input.outputMode,
        updatedAt: now,
      })
      .where(eq(communicationMessages.id, input.id))
      .returning();
    return row;
  }
  const [row] = await database
    .insert(communicationMessages)
    .values({
      id: input.id,
      childId: input.childId,
      sessionId: input.sessionId,
      deviceId: input.deviceId,
      segments: input.segments,
      childConfirmed: input.childConfirmed,
      outputMode: input.outputMode,
      status: "draft",
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return row;
}

export async function getPlayCommMessage(id: string): Promise<CommunicationMessageRow | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(communicationMessages)
    .where(eq(communicationMessages.id, id))
    .limit(1);
  return row;
}

export async function sendPlayCommMessage(id: string): Promise<CommunicationMessageRow | undefined> {
  const database = requireDatabase();
  const now = new Date();
  const [row] = await database
    .update(communicationMessages)
    .set({
      status: "sent",
      childConfirmed: true,
      updatedAt: now,
    })
    .where(and(eq(communicationMessages.id, id), eq(communicationMessages.status, "draft")))
    .returning();
  return row;
}

export async function deletePlayCommDraft(id: string): Promise<CommunicationMessageRow | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .delete(communicationMessages)
    .where(and(eq(communicationMessages.id, id), eq(communicationMessages.status, "draft")))
    .returning();
  return row;
}

export async function insertFunctionalSupportEvent(row: {
  childId: number;
  sessionId: string;
  contextId?: string | null;
  responseId: string;
  modality: string;
  initiatedBy: "child" | "partner_assisted";
  occurredAt: Date;
}): Promise<FunctionalSupportEventRow> {
  assertInsertPayload(row, "functional_support_events");
  const database = requireDatabase();
  const [created] = await database
    .insert(functionalSupportEvents)
    .values({
      childId: row.childId,
      sessionId: row.sessionId,
      contextId: row.contextId ?? null,
      responseId: row.responseId,
      modality: row.modality,
      initiatedBy: row.initiatedBy,
      occurredAt: row.occurredAt,
    })
    .returning();
  return created;
}

export async function getFunctionalSupportEvent(
  id: number,
): Promise<FunctionalSupportEventRow | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(functionalSupportEvents)
    .where(eq(functionalSupportEvents.id, id))
    .limit(1);
  return row;
}

export async function insertPartnerResponseEvent(row: {
  functionalSupportEventId: number;
  actionId: string;
  recordedBy: "caregiver" | "teacher" | "clinician";
  occurredAt: Date;
}): Promise<PartnerResponseEventRow> {
  assertInsertPayload(row, "partner_response_events");
  const database = requireDatabase();
  const [created] = await database
    .insert(partnerResponseEvents)
    .values({
      functionalSupportEventId: row.functionalSupportEventId,
      actionId: row.actionId,
      recordedBy: row.recordedBy,
      occurredAt: row.occurredAt,
    })
    .returning();
  return created;
}

export async function listFunctionalSupportEvents(
  childId: number,
  options?: { since?: Date },
): Promise<FunctionalSupportEventRow[]> {
  const database = requireDatabase();
  const filters = [eq(functionalSupportEvents.childId, childId)];
  if (options?.since) filters.push(gte(functionalSupportEvents.occurredAt, options.since));
  return database
    .select()
    .from(functionalSupportEvents)
    .where(and(...filters))
    .orderBy(desc(functionalSupportEvents.occurredAt));
}

export async function listRepairEvents(
  childId: number,
  options?: { since?: Date },
): Promise<RepairEventRow[]> {
  const database = requireDatabase();
  const filters = [eq(repairEvents.childId, childId)];
  if (options?.since) filters.push(gte(repairEvents.occurredAt, options.since));
  return database
    .select()
    .from(repairEvents)
    .where(and(...filters))
    .orderBy(desc(repairEvents.occurredAt));
}

export async function insertRepairEvent(row: {
  actionId: string;
  childId: number;
  sessionId: string;
  priorMessageId?: string | null;
  newSegmentId?: string | null;
  occurredAt: Date;
}): Promise<RepairEventRow> {
  assertInsertPayload(row, "repair_events");
  const database = requireDatabase();
  const [created] = await database
    .insert(repairEvents)
    .values({
      actionId: row.actionId,
      childId: row.childId,
      sessionId: row.sessionId,
      priorMessageId: row.priorMessageId ?? null,
      newSegmentId: row.newSegmentId ?? null,
      occurredAt: row.occurredAt,
    })
    .returning();
  return created;
}

export async function listFunctionalSupportPlans(childId: number): Promise<FunctionalSupportPlanRow[]> {
  const database = requireDatabase();
  return database
    .select()
    .from(functionalSupportPlans)
    .where(eq(functionalSupportPlans.childId, childId));
}

export async function getFunctionalSupportPlan(
  id: string,
): Promise<FunctionalSupportPlanRow | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(functionalSupportPlans)
    .where(eq(functionalSupportPlans.id, id))
    .limit(1);
  return row;
}

export async function upsertFunctionalSupportPlan(row: {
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
}): Promise<FunctionalSupportPlanRow> {
  assertInsertPayload(row, "functional_support_plans");
  const database = requireDatabase();
  const now = new Date();
  const existing = await getFunctionalSupportPlan(row.id);
  if (existing) {
    if (existing.childId !== row.childId) {
      throw Object.assign(new Error("Plan belongs to another child"), { status: 403 });
    }
    const [updated] = await database
      .update(functionalSupportPlans)
      .set({
        context: row.context,
        label: row.label,
        selectedBy: row.selectedBy,
        reviewedBy: row.reviewedBy,
        reviewedAt: row.reviewedAt,
        nextReviewAt: row.nextReviewAt,
        approvedResponses: row.approvedResponses,
        preventionSupports: row.preventionSupports,
        partnerNotes: row.partnerNotes ?? null,
        safetyNotes: row.safetyNotes ?? null,
        established: row.established,
        updatedAt: now,
      })
      .where(eq(functionalSupportPlans.id, row.id))
      .returning();
    return updated;
  }
  const [created] = await database
    .insert(functionalSupportPlans)
    .values({
      id: row.id,
      childId: row.childId,
      context: row.context,
      label: row.label,
      selectedBy: row.selectedBy,
      reviewedBy: row.reviewedBy,
      reviewedAt: row.reviewedAt,
      nextReviewAt: row.nextReviewAt,
      approvedResponses: row.approvedResponses,
      preventionSupports: row.preventionSupports,
      partnerNotes: row.partnerNotes ?? null,
      safetyNotes: row.safetyNotes ?? null,
      established: row.established,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return created;
}
