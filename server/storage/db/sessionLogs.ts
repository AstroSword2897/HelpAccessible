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
import { recordSessionLogCreate } from "../../observability/metrics";
// Domain: sessionLogs (DatabaseStorage)
export async function createSessionLog(log: InsertSessionLog): Promise<SessionLog> {
  const database = requireDatabase();
  const payload =
    log.payload && typeof log.payload === "object" && !Array.isArray(log.payload)
      ? (log.payload as Record<string, unknown>)
      : null;
  const [newLog] = await database
    .insert(sessionLogs)
    .values({
      childId: log.childId,
      eventType: log.eventType,
      details: log.details,
      isCorrect: log.isCorrect,
      responseTimeMs: log.responseTimeMs,
      payload,
      createdAtTz: log.createdAtTz ?? new Date(),
      payloadSchemaVersion: log.payloadSchemaVersion ?? 1,
    })
    .returning();
  recordSessionLogCreate(Boolean(payload));
  return newLog;
}

export async function getSessionLogs(
  childId: number,
  limitOrOptions?: number | { limit?: number; offset?: number; since?: Date; eventType?: string },
  offsetArg?: number,
): Promise<SessionLog[]> {
  const database = requireDatabase();
  const options =
    typeof limitOrOptions === "number"
      ? { limit: limitOrOptions, offset: offsetArg ?? 0 }
      : limitOrOptions;
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
  const since = options?.since;
  const eventType = options?.eventType?.trim() || null;

  const predicates = [eq(sessionLogs.childId, childId)];
  if (since) {
    predicates.push(
      sql`COALESCE(${sessionLogs.createdAtTz}, ${sessionLogs.createdAt}) >= ${since}`,
    );
  }
  if (eventType) predicates.push(eq(sessionLogs.eventType, eventType));

  return await database
    .select()
    .from(sessionLogs)
    .where(and(...predicates))
    .orderBy(
      desc(sql`COALESCE(${sessionLogs.createdAtTz}, ${sessionLogs.createdAt})`),
      desc(sessionLogs.id),
    )
    .limit(limit)
    .offset(offset);
}

export async function countSessionLogsByDay(
  childId: number,
  options: { since: Date; eventType?: string },
): Promise<Array<{ day: string; count: number }>> {
  const database = requireDatabase();
  const eventType = options.eventType?.trim() || null;
  const predicates = [eq(sessionLogs.childId, childId), gte(sessionLogs.createdAt, options.since)];
  if (eventType) predicates.push(eq(sessionLogs.eventType, eventType));

  // Use ::date for timestamp-without-time-zone columns (session_logs.created_at).
  const rows = await database
    .select({
      day: sql<string>`to_char((${sessionLogs.createdAt})::date, 'YYYY-MM-DD')`,
      count: sql<number>`count(*)::int`,
    })
    .from(sessionLogs)
    .where(and(...predicates))
    .groupBy(sql`(${sessionLogs.createdAt})::date`)
    .orderBy(sql`(${sessionLogs.createdAt})::date`);

  return rows.map((r) => ({ day: String(r.day), count: Number(r.count) || 0 }));
}

export async function getPrompts(): Promise<Prompt[]> {
  const database = requireDatabase();
  return await database.select().from(prompts).orderBy(prompts.id);
}

export async function createPrompt(prompt: InsertPrompt): Promise<Prompt> {
  const normalizedOptions = Array.from(
    prompt.options as ArrayLike<unknown>,
    (option) => String(option),
  );
  const database = requireDatabase();
  const [newPrompt] = await database
    .insert(prompts)
    .values({ ...prompt, options: normalizedOptions })
    .returning();
  return newPrompt;
}

