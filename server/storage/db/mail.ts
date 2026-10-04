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
// Domain: mail (DatabaseStorage)
export async function createEmailDelivery(delivery: InsertEmailDelivery): Promise<EmailDelivery> {
  const database = requireDatabase();
  const [row] = await database
    .insert(emailDeliveries)
    .values({
      ...delivery,
      updatedAt: delivery.updatedAt ?? new Date(),
    })
    .returning();
  return row;
}

export async function updateEmailDelivery(
  id: number,
  updates: Partial<
    Pick<
      EmailDelivery,
      | "status"
      | "failureReason"
      | "accepted"
      | "rejected"
      | "detail"
      | "providerMessageId"
      | "latestEventAt"
      | "updatedAt"
    >
  >,
): Promise<EmailDelivery | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .update(emailDeliveries)
    .set({ ...updates, updatedAt: updates.updatedAt ?? new Date() })
    .where(eq(emailDeliveries.id, id))
    .returning();
  return row;
}

export async function getEmailDeliveryByProviderMessageId(providerMessageId: string): Promise<EmailDelivery | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(emailDeliveries)
    .where(eq(emailDeliveries.providerMessageId, providerMessageId))
    .limit(1);
  return row;
}

export async function createEmailDeliveryEvent(event: InsertEmailDeliveryEvent): Promise<EmailDeliveryEvent | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .insert(emailDeliveryEvents)
    .values(event)
    .onConflictDoNothing({ target: emailDeliveryEvents.providerEventId })
    .returning();
  return row;
}

export async function upsertMailProviderConnection(
  connection: InsertMailProviderConnection,
): Promise<MailProviderConnection> {
  const database = requireDatabase();
  const [existing] = await database
    .select()
    .from(mailProviderConnections)
    .where(
      and(
        eq(mailProviderConnections.provider, connection.provider ?? "mailgun"),
        connection.mailboxAddress != null
          ? eq(mailProviderConnections.mailboxAddress, connection.mailboxAddress)
          : isNull(mailProviderConnections.mailboxAddress),
      ),
    )
    .limit(1);
  if (existing) {
    const [updated] = await database
      .update(mailProviderConnections)
      .set({ ...connection, updatedAt: new Date() })
      .where(eq(mailProviderConnections.id, existing.id))
      .returning();
    return updated;
  }
  const [row] = await database
    .insert(mailProviderConnections)
    .values({
      ...connection,
      updatedAt: connection.updatedAt ?? new Date(),
    })
    .returning();
  return row;
}

export async function getMailProviderConnectionByProviderAndMailbox(
  provider: MailProviderConnection["provider"],
  mailboxAddress: string | null,
): Promise<MailProviderConnection | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(mailProviderConnections)
    .where(
      and(
        eq(mailProviderConnections.provider, provider),
        mailboxAddress != null
          ? eq(mailProviderConnections.mailboxAddress, mailboxAddress)
          : isNull(mailProviderConnections.mailboxAddress),
      ),
    )
    .limit(1);
  return row;
}

export async function getMailProviderConnection(id: number): Promise<MailProviderConnection | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(mailProviderConnections)
    .where(eq(mailProviderConnections.id, id))
    .limit(1);
  return row;
}

export async function upsertMailbox(mailbox: InsertMailbox): Promise<Mailbox> {
  const database = requireDatabase();
  const [existing] = await database
    .select()
    .from(mailboxes)
    .where(and(eq(mailboxes.connectionId, mailbox.connectionId), eq(mailboxes.address, mailbox.address)))
    .limit(1);
  if (existing) {
    const [updated] = await database
      .update(mailboxes)
      .set({ ...mailbox, updatedAt: new Date() })
      .where(eq(mailboxes.id, existing.id))
      .returning();
    return updated;
  }
  const [row] = await database
    .insert(mailboxes)
    .values({
      ...mailbox,
      updatedAt: mailbox.updatedAt ?? new Date(),
    })
    .returning();
  return row;
}

export async function getMailboxByAddress(connectionId: number, address: string): Promise<Mailbox | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(mailboxes)
    .where(and(eq(mailboxes.connectionId, connectionId), eq(mailboxes.address, address)))
    .limit(1);
  return row;
}

export async function getMailbox(id: number): Promise<Mailbox | undefined> {
  const database = requireDatabase();
  const [row] = await database.select().from(mailboxes).where(eq(mailboxes.id, id)).limit(1);
  return row;
}

export async function upsertMailSyncCursor(cursor: InsertMailSyncCursor): Promise<MailSyncCursor> {
  const database = requireDatabase();
  const [existing] = await database
    .select()
    .from(mailSyncCursors)
    .where(and(eq(mailSyncCursors.connectionId, cursor.connectionId), eq(mailSyncCursors.cursorType, cursor.cursorType)))
    .limit(1);
  if (existing) {
    const [updated] = await database
      .update(mailSyncCursors)
      .set({ ...cursor, updatedAt: new Date() })
      .where(eq(mailSyncCursors.id, existing.id))
      .returning();
    return updated;
  }
  const [row] = await database
    .insert(mailSyncCursors)
    .values({
      ...cursor,
      updatedAt: cursor.updatedAt ?? new Date(),
    })
    .returning();
  return row;
}

export async function getMailSyncCursor(connectionId: number, cursorType: string): Promise<MailSyncCursor | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(mailSyncCursors)
    .where(and(eq(mailSyncCursors.connectionId, connectionId), eq(mailSyncCursors.cursorType, cursorType)))
    .limit(1);
  return row;
}

export async function upsertMailMessage(message: InsertMailMessage): Promise<MailMessage> {
  const database = requireDatabase();
  let existing: MailMessage | undefined;
  if (message.sourceMessageUrl) {
    [existing] = await database
      .select()
      .from(mailMessages)
      .where(eq(mailMessages.sourceMessageUrl, message.sourceMessageUrl))
      .limit(1);
  }
  if (!existing && message.providerEventId) {
    [existing] = await database
      .select()
      .from(mailMessages)
      .where(eq(mailMessages.providerEventId, message.providerEventId))
      .limit(1);
  }
  if (existing) {
    const [updated] = await database
      .update(mailMessages)
      .set({ ...message, updatedAt: new Date() })
      .where(eq(mailMessages.id, existing.id))
      .returning();
    return updated;
  }
  const [row] = await database
    .insert(mailMessages)
    .values({
      ...message,
      updatedAt: message.updatedAt ?? new Date(),
    })
    .returning();
  return row;
}

export async function getMailMessageBySourceUrl(sourceMessageUrl: string): Promise<MailMessage | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(mailMessages)
    .where(eq(mailMessages.sourceMessageUrl, sourceMessageUrl))
    .limit(1);
  return row;
}

export async function listMailMessages(mailboxId: number, limit = 50): Promise<MailMessage[]> {
  const database = requireDatabase();
  return database
    .select()
    .from(mailMessages)
    .where(eq(mailMessages.mailboxId, mailboxId))
    .orderBy(desc(mailMessages.receivedAt), desc(mailMessages.id))
    .limit(limit);
}

export async function getMailMessage(id: number): Promise<MailMessage | undefined> {
  const database = requireDatabase();
  const [row] = await database.select().from(mailMessages).where(eq(mailMessages.id, id)).limit(1);
  return row;
}

export async function replaceMailAttachments(messageId: number, attachments: InsertMailAttachment[]): Promise<MailAttachment[]> {
  const database = requireDatabase();
  await database.delete(mailAttachments).where(eq(mailAttachments.messageId, messageId));
  if (attachments.length === 0) return [];
  return database
    .insert(mailAttachments)
    .values(attachments.map((attachment) => ({ ...attachment, messageId })))
    .returning();
}

export async function listMailAttachments(messageId: number): Promise<MailAttachment[]> {
  const database = requireDatabase();
  return database
    .select()
    .from(mailAttachments)
    .where(eq(mailAttachments.messageId, messageId))
    .orderBy(desc(mailAttachments.id));
}

export async function upsertEmailInboxMessage(message: InsertEmailInboxMessage): Promise<EmailInboxMessage> {
  const database = requireDatabase();
  const [existing] = await database
    .select()
    .from(emailInboxMessages)
    .where(eq(emailInboxMessages.messageUrl, message.messageUrl))
    .limit(1);
  if (existing) {
    const [updated] = await database
      .update(emailInboxMessages)
      .set(message)
      .where(eq(emailInboxMessages.id, existing.id))
      .returning();
    return updated;
  }
  const [row] = await database.insert(emailInboxMessages).values(message).returning();
  return row;
}

export async function listEmailInboxMessages(limit = 50): Promise<EmailInboxMessage[]> {
  const database = requireDatabase();
  return database
    .select()
    .from(emailInboxMessages)
    .orderBy(desc(emailInboxMessages.receivedAt), desc(emailInboxMessages.id))
    .limit(limit);
}

export async function getEmailInboxMessage(id: number): Promise<EmailInboxMessage | undefined> {
  const database = requireDatabase();
  const [row] = await database.select().from(emailInboxMessages).where(eq(emailInboxMessages.id, id)).limit(1);
  return row;
}

