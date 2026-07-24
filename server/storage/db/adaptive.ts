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
import { adaptiveAuditEntrySchema, adaptiveStateSnapshotSchema } from "@shared/adaptive/snapshots";

/** Namespace key for pg_advisory_xact_lock(int, int) — adaptive per-child serialization. */
const ADAPTIVE_ADVISORY_NS = 872014;

// Domain: adaptive (DatabaseStorage)
export async function createAdaptiveStateSnapshot(
  row: InsertAdaptiveStateSnapshotRow,
): Promise<AdaptiveStateSnapshotRow> {
  const database = requireDatabase();
  const [created] = await database.insert(adaptiveStateSnapshots).values(row).returning();
  return created;
}

export async function getLatestAdaptiveStateSnapshot(childId: number): Promise<AdaptiveStateSnapshot | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .select({ snapshot: adaptiveStateSnapshots.snapshot })
    .from(adaptiveStateSnapshots)
    .where(eq(adaptiveStateSnapshots.childId, childId))
    .orderBy(desc(adaptiveStateSnapshots.sequenceNumber), desc(adaptiveStateSnapshots.id))
    .limit(1);
  return row?.snapshot;
}

export async function listAdaptiveStateSnapshots(
  childId: number,
  options?: { limit?: number; offset?: number },
): Promise<AdaptiveStateSnapshot[]> {
  const database = requireDatabase();
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
  const rows = await database
    .select({ snapshot: adaptiveStateSnapshots.snapshot })
    .from(adaptiveStateSnapshots)
    .where(eq(adaptiveStateSnapshots.childId, childId))
    .orderBy(desc(adaptiveStateSnapshots.sequenceNumber), desc(adaptiveStateSnapshots.id))
    .limit(limit)
    .offset(offset);
  return rows.map((row) => row.snapshot);
}

export async function createAdaptiveAuditEvent(
  row: InsertAdaptiveAuditEventRow,
): Promise<AdaptiveAuditEventRow> {
  const database = requireDatabase();
  const [created] = await database.insert(adaptiveAuditEvents).values(row).returning();
  return created;
}

export async function listAdaptiveAuditEvents(
  childId: number,
  options?: { limit?: number; offset?: number },
): Promise<AdaptiveAuditEntry[]> {
  const database = requireDatabase();
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
  const rows = await database
    .select({ audit: adaptiveAuditEvents.audit })
    .from(adaptiveAuditEvents)
    .where(eq(adaptiveAuditEvents.childId, childId))
    .orderBy(desc(adaptiveAuditEvents.sequenceNumber), desc(adaptiveAuditEvents.id))
    .limit(limit)
    .offset(offset);
  return rows.map((row) => row.audit);
}

export async function createAdaptiveStateTransition(args: {
  childId: number;
  eventId: string;
  build: (ctx: {
    previousSnapshot: AdaptiveStateSnapshot | null;
    nextSequenceNumber: number;
  }) => {
    schemaVersion: number;
    eventType: string;
    snapshot: AdaptiveStateSnapshot;
    audit: AdaptiveAuditEntry;
  };
}): Promise<{ applied: boolean; snapshot: AdaptiveStateSnapshot; audit: AdaptiveAuditEntry }> {
  const database = requireDatabase();
  return database.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADAPTIVE_ADVISORY_NS}, ${args.childId})`);

    const [existingAudit] = await tx
      .select()
      .from(adaptiveAuditEvents)
      .where(eq(adaptiveAuditEvents.eventId, args.eventId))
      .limit(1);

    if (existingAudit) {
      const audit = adaptiveAuditEntrySchema.parse(existingAudit.audit);
      const [snapRow] = await tx
        .select({ snapshot: adaptiveStateSnapshots.snapshot })
        .from(adaptiveStateSnapshots)
        .where(
          and(
            eq(adaptiveStateSnapshots.childId, args.childId),
            eq(adaptiveStateSnapshots.sequenceNumber, existingAudit.sequenceNumber),
          ),
        )
        .limit(1);
      if (!snapRow) {
        throw new Error(
          `adaptive audit eventId=${args.eventId} exists without matching snapshot sequence=${existingAudit.sequenceNumber}`,
        );
      }
      return {
        applied: false,
        snapshot: adaptiveStateSnapshotSchema.parse(snapRow.snapshot),
        audit,
      };
    }

    const [latest] = await tx
      .select({
        snapshot: adaptiveStateSnapshots.snapshot,
        sequenceNumber: adaptiveStateSnapshots.sequenceNumber,
      })
      .from(adaptiveStateSnapshots)
      .where(eq(adaptiveStateSnapshots.childId, args.childId))
      .orderBy(desc(adaptiveStateSnapshots.sequenceNumber), desc(adaptiveStateSnapshots.id))
      .limit(1);

    const previousSnapshot = latest?.snapshot ?? null;
    const nextSequenceNumber = (latest?.sequenceNumber ?? 0) + 1;
    const built = args.build({ previousSnapshot, nextSequenceNumber });

    await tx.insert(adaptiveStateSnapshots).values({
      childId: args.childId,
      schemaVersion: built.schemaVersion,
      sequenceNumber: nextSequenceNumber,
      snapshot: built.snapshot,
    });
    await tx.insert(adaptiveAuditEvents).values({
      childId: args.childId,
      schemaVersion: built.schemaVersion,
      sequenceNumber: nextSequenceNumber,
      eventId: args.eventId,
      eventType: built.eventType,
      audit: built.audit,
    });

    return { applied: true, snapshot: built.snapshot, audit: built.audit };
  });
}

