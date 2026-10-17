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
import { recordOutboxInsertDuration } from "../../observability/metrics";
// Domain: outbox (DatabaseStorage)
export async function insertOutboxEvent(row: InsertOutboxEvent): Promise<OutboxEvent> {
  const started = Date.now();
  try {
    const database = requireDatabase();
    const [created] = await database.insert(outboxEvents).values(row).returning();
    return created;
  } finally {
    recordOutboxInsertDuration(Date.now() - started);
  }
}

export async function claimUnpublishedOutboxEvents(opts: {
  limit: number;
  maxAttempts: number;
}): Promise<OutboxEvent[]> {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    const selected = await tx
      .select()
      .from(outboxEvents)
      .where(outboxClaimEligibleWhere(opts.maxAttempts))
      .orderBy(asc(outboxEvents.id))
      .limit(opts.limit)
      .for("update", { skipLocked: true });

    const now = new Date();
    const claimed: OutboxEvent[] = [];
    for (const row of selected) {
      const [updated] = await tx
        .update(outboxEvents)
        .set({ claimedAt: now })
        .where(eq(outboxEvents.id, row.id))
        .returning();
      claimed.push(updated ?? { ...row, claimedAt: now });
    }
    return claimed;
  });
}

export async function markOutboxPublished(ids: number[], publishedAt: Date): Promise<void> {
  if (ids.length === 0) return;
  const database = requireDatabase();
  await database
    .update(outboxEvents)
    .set({ publishedAt, claimedAt: null })
    .where(sql`${outboxEvents.id} IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
}

export async function recordOutboxPublishFailure(id: number, error: string): Promise<void> {
  const database = requireDatabase();
  await database
    .update(outboxEvents)
    .set({
      attemptCount: sql`${outboxEvents.attemptCount} + 1`,
      lastError: error.slice(0, 2000),
      claimedAt: null,
    })
    .where(eq(outboxEvents.id, id));
}

export async function processUnpublishedOutboxBatch(
  opts: { limit: number; maxAttempts: number },
  handler: (row: OutboxEvent) => Promise<"published" | "failed">,
): Promise<{ published: number; failed: number }> {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(outboxEvents)
      .where(outboxClaimEligibleWhere(opts.maxAttempts))
      .orderBy(asc(outboxEvents.id))
      .limit(opts.limit)
      .for("update", { skipLocked: true });

    let published = 0;
    let failed = 0;
    const now = new Date();

    for (const row of rows) {
      let result: "published" | "failed";
      try {
        result = await handler(row);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await tx
          .update(outboxEvents)
          .set({
            attemptCount: sql`${outboxEvents.attemptCount} + 1`,
            lastError: message.slice(0, 2000),
            claimedAt: null,
          })
          .where(eq(outboxEvents.id, row.id));
        failed += 1;
        continue;
      }

      if (result === "published") {
        await tx
          .update(outboxEvents)
          .set({ publishedAt: now, lastError: null, claimedAt: null })
          .where(eq(outboxEvents.id, row.id));
        published += 1;
      } else {
        await tx
          .update(outboxEvents)
          .set({
            attemptCount: sql`${outboxEvents.attemptCount} + 1`,
            lastError: "handler returned failed",
            claimedAt: null,
          })
          .where(eq(outboxEvents.id, row.id));
        failed += 1;
      }
    }

    return { published, failed };
  });
}

export async function countStuckOutboxEvents(maxAttempts: number): Promise<number> {
  const database = requireDatabase();
  const [row] = await database
    .select({ count: sql<number>`count(*)::int` })
    .from(outboxEvents)
    .where(
      and(isNull(outboxEvents.publishedAt), gte(outboxEvents.attemptCount, maxAttempts)),
    );
  return Number(row?.count ?? 0);
}

export async function countPendingOutboxEvents(maxAttempts: number): Promise<number> {
  const database = requireDatabase();
  const [row] = await database
    .select({ count: sql<number>`count(*)::int` })
    .from(outboxEvents)
    .where(
      and(isNull(outboxEvents.publishedAt), lt(outboxEvents.attemptCount, maxAttempts)),
    );
  return Number(row?.count ?? 0);
}

/**
 * created_at is not indexed: the partial index idx_outbox_events_unpublished narrows to waiting rows (normally
 * few), which are then sorted. Ordering by id would be index-only but is not guaranteed to follow created_at.
 */
export async function oldestPendingOutboxCreatedAt(maxAttempts: number): Promise<Date | null> {
  const database = requireDatabase();
  const [row] = await database
    .select({ createdAt: outboxEvents.createdAt })
    .from(outboxEvents)
    .where(and(isNull(outboxEvents.publishedAt), lt(outboxEvents.attemptCount, maxAttempts)))
    .orderBy(asc(outboxEvents.createdAt))
    .limit(1);
  return row?.createdAt ?? null;
}

