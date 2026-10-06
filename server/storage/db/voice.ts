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
  type VoiceSystemSummary,
  type VoiceUsageSummary,
  outboxEvents,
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
// Domain: voice (DatabaseStorage)
/**
 * Returns null only when a row with the same (child_id, client_event_id) already exists: the
 * conflict target is exactly the partial unique index from migration 072, so any other conflict
 * still raises. Rows without a clientEventId never conflict and are always inserted.
 */
export async function createVoiceUsageEvent(event: InsertVoiceUsageEvent): Promise<VoiceUsageEvent | null> {
  const database = requireDatabase();
  const [row] = await database
    .insert(voiceUsageEvents)
    .values(event)
    .onConflictDoNothing({
      target: [voiceUsageEvents.childId, voiceUsageEvents.clientEventId],
      where: sql`${voiceUsageEvents.clientEventId} IS NOT NULL`,
    })
    .returning();
  return row ?? null;
}

export async function listVoiceUsageEvents(
  childId: number,
  options?: { limit?: number; offset?: number },
): Promise<VoiceUsageEvent[]> {
  const database = requireDatabase();
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
  return await database
    .select()
    .from(voiceUsageEvents)
    .where(eq(voiceUsageEvents.childId, childId))
    .orderBy(desc(voiceUsageEvents.createdAt), desc(voiceUsageEvents.id))
    .limit(limit)
    .offset(offset);
}

export async function getVoiceUsageSummary(childId: number, sampleEnrolled: boolean): Promise<VoiceUsageSummary> {
  const database = requireDatabase();
  const rows = await database
    .select()
    .from(voiceUsageEvents)
    .where(eq(voiceUsageEvents.childId, childId));
  return summarizeVoiceUsageEvents(rows, sampleEnrolled);
}

export async function createVoiceSystemEvent(event: InsertVoiceSystemEvent): Promise<VoiceSystemEvent> {
  const database = requireDatabase();
  const [row] = await database.insert(voiceSystemEvents).values(event).returning();
  return row;
}

export async function getVoiceSystemSummary(): Promise<VoiceSystemSummary> {
  const database = requireDatabase();
  const rows = await database.select().from(voiceSystemEvents);
  return summarizeVoiceSystemEvents(rows);
}

