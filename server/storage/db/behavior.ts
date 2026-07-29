import { db } from "../../db";
import {
  childProfiles,
  emailDeliveries,
  emailDeliveryEvents,
  emailInboxMessages,
  mailAttachments,
  mailMessages,
  mailProviderConnections,
  mailSyncCursors,
  mailboxes,
  sessionLogs,
  adaptiveAuditEvents,
  adaptiveStateSnapshots,
  voiceSystemEvents,
  voiceUsageEvents,
  prompts,
  skillAssessments,
  carePlanItems,
  interventionCompletions,
  outcomeSnapshots,
  tabletEvents,
  behaviorEvents,
  learnerProfiles,
  skillTargets,
  skillSessionLogs,
  type LearnerProfileRow,
  type InsertLearnerProfile,
  type SkillTargetRow,
  type SkillSessionLogRow,
  users,
  sessions,
  passwordResetTokens,
  passwordResetOtps,
  type InsertChildProfile,
  type InsertSessionLog,
  type InsertAdaptiveAuditEventRow,
  type InsertAdaptiveStateSnapshotRow,
  type InsertVoiceSystemEvent,
  type InsertVoiceUsageEvent,
  type InsertEmailDelivery,
  type InsertEmailDeliveryEvent,
  type InsertEmailInboxMessage,
  type InsertMailAttachment,
  type InsertMailMessage,
  type InsertMailProviderConnection,
  type InsertMailSyncCursor,
  type InsertMailbox,
  type InsertPrompt,
  type InsertSkillAssessment,
  type InsertUser,
  type InsertSession,
  type ChildProfile,
  type SessionLog,
  type AdaptiveAuditEventRow,
  type AdaptiveStateSnapshotRow,
  type VoiceSystemEvent,
  type VoiceUsageEvent,
  type EmailDelivery,
  type EmailDeliveryEvent,
  type EmailInboxMessage,
  type MailAttachment,
  type MailMessage,
  type MailProviderConnection,
  type MailSyncCursor,
  type Mailbox,
  type Prompt,
  type SkillAssessment,
  type CarePlanItem,
  type InsertCarePlanItem,
  type InsertInterventionCompletion,
  type InterventionCompletion,
  type InsertOutcomeSnapshot,
  type OutcomeSnapshot,
  type TabletEvent,
  type InsertTabletEvent,
  type BehaviorEvent,
  type InsertBehaviorEvent,
  type InsertCrisisEvent,
  type InsertCrisisSignalSnapshot,
  type CrisisEvent,
  type CrisisSignalSnapshot,
  type CrisisTriggerType,
  type CrisisSuppressionRule,
  type TherapistInvite,
  type TherapistChildLink,
  type User,
  type Session,
  type UpdateChildProfileRequest,
  type OutboxEvent,
  type InsertOutboxEvent,
  outboxEvents,
  crisisEvents,
} from "@shared/schema";
import { normalizeTagsForStorage } from "@shared/behavior/normalize";
import { and, asc, desc, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import type { CarePlanPatchItem } from "@shared/behavior/carePlanPatch";
import type { AdaptiveAuditEntry, AdaptiveStateSnapshot } from "@shared/adaptive/snapshots";
import * as phase4Db from "../../phase4StorageCore";
import {
  buildBehaviorCreatedOutbox,
  buildCommunicationTapOutbox,
  buildCrisisFiredOutbox,
} from "../../events/outboxEnvelopes";
import type { IStorage } from "../types";
import { requireDatabase, outboxClaimEligibleWhere, summarizeVoiceUsageEvents, summarizeVoiceSystemEvents, outboxClaimLeaseMs } from "../helpers";
// Domain: behavior (DatabaseStorage)
export async function listCarePlanItems(childId: number): Promise<CarePlanItem[]> {
  const database = requireDatabase();
  return await database
    .select()
    .from(carePlanItems)
    .where(eq(carePlanItems.childId, childId))
    .orderBy(carePlanItems.reviewDate);
}

export async function replaceCarePlanItems(childId: number, items: InsertCarePlanItem[]): Promise<CarePlanItem[]> {
  const database = requireDatabase();
  await database.delete(carePlanItems).where(eq(carePlanItems.childId, childId));
  const rows = await database.insert(carePlanItems).values(items.map((item) => ({ ...item, childId }))).returning();
  return rows;
}

export async function appendCarePlanItems(childId: number, items: CarePlanPatchItem[]): Promise<CarePlanItem[]> {
  if (items.length === 0) return [];
  const database = requireDatabase();
  const now = new Date();
  const rows = await database
    .insert(carePlanItems)
    .values(
      items.map((item) => ({
        childId,
        goalText: item.goalText,
        reviewDate: item.reviewDate,
        notes: null,
        status: item.status,
        source: item.source,
        interventionId: item.interventionId,
        sourcePatternId: item.sourcePatternId,
        sourceRuleId: item.sourceRuleId,
        appliedAt: now,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .returning();
  return rows;
}

export async function applyCarePlanWithOutcomeSnapshot(
  childId: number,
  items: CarePlanPatchItem[],
  snapshot: InsertOutcomeSnapshot,
): Promise<CarePlanItem[]> {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    let inserted: CarePlanItem[] = [];
    if (items.length > 0) {
      const now = new Date();
      inserted = await tx
        .insert(carePlanItems)
        .values(
          items.map((item) => ({
            childId,
            goalText: item.goalText,
            reviewDate: item.reviewDate,
            notes: null,
            status: item.status,
            source: item.source,
            interventionId: item.interventionId,
            sourcePatternId: item.sourcePatternId,
            sourceRuleId: item.sourceRuleId,
            appliedAt: now,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .returning();
    }
    await tx.insert(outcomeSnapshots).values({
      childId,
      windowDays: snapshot.windowDays,
      patternIds: snapshot.patternIds,
      severityCounts: snapshot.severityCounts,
      abcEventCount: snapshot.abcEventCount,
      recommendationIds: snapshot.recommendationIds,
      adherence7d: snapshot.adherence7d ?? null,
    });
    return inserted;
  });
}

export async function recordInterventionCompletion(
  childId: number,
  completion: Omit<InsertInterventionCompletion, "childId">,
): Promise<InterventionCompletion> {
  const database = requireDatabase();
  const completedAt = completion.completedAt ?? new Date();
  const inserted = await database
    .insert(interventionCompletions)
    .values({
      childId,
      interventionId: completion.interventionId,
      completedAt,
      source: completion.source ?? "manual",
      carePlanItemId: completion.carePlanItemId ?? null,
      notes: completion.notes ?? null,
    })
    .returning();

  if (inserted[0]) return inserted[0];

  const [existing] = await database
    .select()
    .from(interventionCompletions)
    .where(
      and(
        eq(interventionCompletions.childId, childId),
        eq(interventionCompletions.interventionId, completion.interventionId),
        eq(interventionCompletions.completedAt, completedAt),
      ),
    )
    .limit(1);
  return existing!;
}

export async function getLastCompletionsByChild(childId: number): Promise<Record<string, Date>> {
  const database = requireDatabase();
  const rows = await database
    .select({
      interventionId: interventionCompletions.interventionId,
      lastAt: sql<Date>`MAX(${interventionCompletions.completedAt})`,
    })
    .from(interventionCompletions)
    .where(eq(interventionCompletions.childId, childId))
    .groupBy(interventionCompletions.interventionId);

  return Object.fromEntries(rows.map((r) => [r.interventionId, new Date(r.lastAt)]));
}

export async function getCompletionsSince(childId: number, since: Date): Promise<InterventionCompletion[]> {
  const database = requireDatabase();
  return await database
    .select()
    .from(interventionCompletions)
    .where(and(eq(interventionCompletions.childId, childId), gte(interventionCompletions.completedAt, since)))
    .orderBy(desc(interventionCompletions.completedAt));
}

export async function insertOutcomeSnapshot(childId: number, snapshot: InsertOutcomeSnapshot): Promise<void> {
  const database = requireDatabase();
  await database.insert(outcomeSnapshots).values({
    childId,
    windowDays: snapshot.windowDays,
    patternIds: snapshot.patternIds,
    severityCounts: snapshot.severityCounts,
    abcEventCount: snapshot.abcEventCount,
    recommendationIds: snapshot.recommendationIds,
    adherence7d: snapshot.adherence7d ?? null,
  });
}

export async function listOutcomeSnapshots(childId: number, limit = 50): Promise<OutcomeSnapshot[]> {
  const database = requireDatabase();
  return await database
    .select()
    .from(outcomeSnapshots)
    .where(eq(outcomeSnapshots.childId, childId))
    .orderBy(desc(outcomeSnapshots.snapshotAt))
    .limit(limit);
}

export async function ingestTabletEvents(childId: number, events: InsertTabletEvent[]): Promise<{ accepted: number; deduped: number }> {
  const database = requireDatabase();
  let accepted = 0;
  let deduped = 0;

  for (const e of events) {
    try {
      const result = await database.transaction(async (tx) => {
        const [existing] = await tx
          .select({ id: tabletEvents.id })
          .from(tabletEvents)
          .where(eq(tabletEvents.clientEventId, e.clientEventId))
          .limit(1);
        if (existing) {
          return "deduped" as const;
        }
        const [row] = await tx
          .insert(tabletEvents)
          .values({
            childId,
            clientEventId: e.clientEventId,
            eventType: e.eventType as TabletEvent["eventType"],
            payload: e.payload as Record<string, unknown>,
            occurredAt: e.occurredAt as unknown as Date,
          })
          .returning();
        if (row.eventType === "communication_tap") {
          const { insert } = buildCommunicationTapOutbox(row);
          await tx.insert(outboxEvents).values(insert);
        }
        return "accepted" as const;
      });
      if (result === "deduped") deduped += 1;
      else accepted += 1;
    } catch (err) {
      // Concurrent inserts can race past the pre-check; unique index turns that into dedupe.
      const code =
        err && typeof err === "object" && "code" in err ? String((err as { code: unknown }).code) : "";
      if (code === "23505") {
        deduped += 1;
        continue;
      }
      throw err;
    }
  }

  return { accepted, deduped };
}

export async function listTabletEvents(
  childId: number,
  options?: { limit?: number; offset?: number; eventType?: TabletEvent["eventType"] },
): Promise<TabletEvent[]> {
  const database = requireDatabase();
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
  const eventType = options?.eventType ?? null;

  const whereClause = eventType
    ? and(eq(tabletEvents.childId, childId), eq(tabletEvents.eventType, eventType))
    : eq(tabletEvents.childId, childId);

  return await database
    .select()
    .from(tabletEvents)
    .where(whereClause)
    .orderBy(desc(tabletEvents.occurredAt), desc(tabletEvents.id))
    .limit(limit)
    .offset(offset);
}

export async function createBehaviorEvent(event: InsertBehaviorEvent): Promise<BehaviorEvent> {
  const database = requireDatabase();
  const contextTags = normalizeTagsForStorage(
    Array.isArray(event.contextTags)
      ? Array.from(event.contextTags as ArrayLike<unknown>, (t) => String(t))
      : [],
  );
  return await database.transaction(async (tx) => {
    const [row] = await tx
      .insert(behaviorEvents)
      .values({
        childId: event.childId,
        antecedent: event.antecedent,
        behavior: event.behavior,
        consequence: event.consequence,
        severity: (event.severity as BehaviorEvent["severity"]) ?? "medium",
        contextTags,
        notes: event.notes ?? null,
        occurredAt: event.occurredAt as unknown as Date,
      })
      .returning();
    const { insert } = buildBehaviorCreatedOutbox(row);
    await tx.insert(outboxEvents).values(insert);
    return row;
  });
}

export async function listBehaviorEvents(
  childId: number,
  options?: { limit?: number; offset?: number; severity?: BehaviorEvent["severity"] },
): Promise<BehaviorEvent[]> {
  const database = requireDatabase();
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
  const severity = options?.severity ?? null;

  const whereClause = severity
    ? and(eq(behaviorEvents.childId, childId), eq(behaviorEvents.severity, severity))
    : eq(behaviorEvents.childId, childId);

  return await database
    .select()
    .from(behaviorEvents)
    .where(whereClause)
    .orderBy(desc(behaviorEvents.occurredAt), desc(behaviorEvents.id))
    .limit(limit)
    .offset(offset);
}

export async function getLearnerProfile(childId: number): Promise<LearnerProfileRow | undefined> {
  const database = requireDatabase();
  const [row] = await database.select().from(learnerProfiles).where(eq(learnerProfiles.childId, childId)).limit(1);
  return row;
}

export async function upsertLearnerProfile(
  childId: number,
  profile: Omit<InsertLearnerProfile, "childId">,
): Promise<LearnerProfileRow> {
  const database = requireDatabase();
  const [row] = await database
    .insert(learnerProfiles)
    .values({ childId, ...profile, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: learnerProfiles.childId,
      set: { ...profile, updatedAt: new Date() },
    })
    .returning();
  return row;
}

export async function listSkillTargets(childId: number): Promise<SkillTargetRow[]> {
  const database = requireDatabase();
  return database.select().from(skillTargets).where(eq(skillTargets.childId, childId));
}

export async function listSkillSessionLogs(childId: number, options?: { limit?: number }): Promise<SkillSessionLogRow[]> {
  const database = requireDatabase();
  const limit = Math.max(1, Math.min(200, options?.limit ?? 200));
  return database
    .select()
    .from(skillSessionLogs)
    .where(eq(skillSessionLogs.childId, childId))
    .orderBy(desc(skillSessionLogs.occurredAt))
    .limit(limit);
}

export async function createTherapistInvite(row: Parameters<IStorage["createTherapistInvite"]>[0]) {
  return phase4Db.dbCreateTherapistInvite(requireDatabase(), row);
}

export async function getTherapistInviteByTokenHash(tokenHash: string) {
  return phase4Db.dbGetTherapistInviteByTokenHash(requireDatabase(), tokenHash);
}

export async function getTherapistInviteById(id: number) {
  return phase4Db.dbGetTherapistInviteById(requireDatabase(), id);
}

export async function listTherapistInvites(caregiverId: number, childId?: number) {
  return phase4Db.dbListTherapistInvites(requireDatabase(), caregiverId, childId);
}

export async function updateTherapistInvite(id: number, updates: Partial<TherapistInvite>) {
  return phase4Db.dbUpdateTherapistInvite(requireDatabase(), id, updates);
}

export async function createTherapistChildLink(row: Parameters<IStorage["createTherapistChildLink"]>[0]) {
  return phase4Db.dbCreateTherapistChildLink(requireDatabase(), row);
}

export async function getTherapistChildLink(therapistId: number, childId: number) {
  return phase4Db.dbGetTherapistChildLink(requireDatabase(), therapistId, childId);
}

export async function revokeTherapistLink(linkId: number, revokedBy: number) {
  return phase4Db.dbRevokeTherapistLink(requireDatabase(), linkId, revokedBy);
}

export async function listTherapistChildLinksForTherapist(therapistId: number) {
  return phase4Db.dbListTherapistChildLinks(requireDatabase(), therapistId);
}

export async function getLinkedTherapistsForChild(childId: number) {
  return phase4Db.dbGetLinkedTherapistsForChild(requireDatabase(), childId);
}

export async function getActiveChildIdsForCrisisSweep(days: number) {
  return phase4Db.dbGetActiveChildIdsForCrisisSweep(requireDatabase(), days);
}

export async function listCrisisSignalSnapshots(childId: number, limit: number) {
  return phase4Db.dbListCrisisSignalSnapshots(requireDatabase(), childId, limit);
}

export async function insertCrisisSignalSnapshot(snapshot: InsertCrisisSignalSnapshot) {
  return phase4Db.dbInsertCrisisSignalSnapshot(requireDatabase(), snapshot);
}

export async function insertCrisisEvent(event: InsertCrisisEvent) {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    const [row] = await tx
      .insert(crisisEvents)
      .values({
        childId: event.childId,
        triggerType: event.triggerType,
        severity: event.severity,
        status: "open",
        triggerPayload: event.triggerPayload,
      })
      .returning();
    const { insert } = buildCrisisFiredOutbox(row);
    await tx.insert(outboxEvents).values(insert);
    return row;
  });
}

export async function getOpenCrisisEvent(childId: number, triggerType: CrisisTriggerType) {
  return phase4Db.dbGetOpenCrisisEvent(requireDatabase(), childId, triggerType);
}

export async function getCrisisEvent(id: number) {
  return phase4Db.dbGetCrisisEvent(requireDatabase(), id);
}

export async function listCrisisEventsForChild(childId: number) {
  return phase4Db.dbListCrisisEventsForChild(requireDatabase(), childId);
}

export async function updateCrisisEventStatus(id: number, fields: Parameters<IStorage["updateCrisisEventStatus"]>[1]) {
  return phase4Db.dbUpdateCrisisEventStatus(requireDatabase(), id, fields);
}

export async function insertCrisisAlertDelivery(row: Parameters<IStorage["insertCrisisAlertDelivery"]>[0]) {
  return phase4Db.dbInsertCrisisAlertDelivery(requireDatabase(), row);
}

export async function updateCrisisAlertDelivery(
  crisisEventId: number,
  recipientId: number,
  channel: "in_app" | "email",
  status: "pending" | "delivered" | "failed" | "failed_permanent",
  failureReason?: string,
  attemptCount?: number,
  lastAttemptAt?: Date | null,
) {
  return phase4Db.dbUpdateCrisisAlertDelivery(
    requireDatabase(),
    crisisEventId,
    recipientId,
    channel,
    status,
    failureReason,
    attemptCount,
    lastAttemptAt,
  );
}

export async function listFailedCrisisEmailDeliveries() {
  return phase4Db.dbListFailedCrisisEmailDeliveries(requireDatabase());
}

export async function listCrisisAlertDeliveriesForRecipient(crisisEventId: number, recipientId: number) {
  return phase4Db.dbListCrisisAlertDeliveriesForRecipient(requireDatabase(), crisisEventId, recipientId);
}

export async function getCrisisSuppressionRules(childId: number) {
  return phase4Db.dbGetCrisisSuppressionRules(requireDatabase(), childId);
}

export async function upsertCrisisSuppressionRule(row: Parameters<IStorage["upsertCrisisSuppressionRule"]>[0]) {
  return phase4Db.dbUpsertCrisisSuppressionRule(requireDatabase(), row);
}

