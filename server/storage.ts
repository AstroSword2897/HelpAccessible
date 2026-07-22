import { db, isDatabaseConfigured } from "./db";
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
  therapistInvites,
  therapistChildLinks,
  crisisEvents,
  crisisAlertDeliveries,
  crisisSuppressionRules,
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
  type VoiceSystemSummary,
  type VoiceUsageEvent,
  type VoiceUsageSummary,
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
  type CrisisStatus,
  type CrisisSuppressionRule,
  type TherapistInvite,
  type TherapistChildLink,
  type User,
  type Session,
  type UpdateChildProfileRequest,
  type AssessmentDomainScores,
  type CommunicationBoardSettings,
  type OutboxEvent,
  type InsertOutboxEvent,
  outboxEvents,
} from "@shared/schema";
import { normalizeTagsForStorage } from "@shared/behavior/normalize";
import { and, asc, desc, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import type { CarePlanPatchItem } from "@shared/behavior/carePlanPatch";
import { hashToken } from "./security/token";
import type { AdaptiveAuditEntry, AdaptiveStateSnapshot } from "@shared/adaptive/snapshots";
import * as phase4Db from "./phase4StorageCore";
import {
  buildBehaviorCreatedOutbox,
  buildCommunicationTapOutbox,
  buildCrisisFiredOutbox,
} from "./events/outboxEnvelopes";

export interface IStorage {
  getChildProfile(id: number): Promise<ChildProfile | undefined>;
  updateChildProfile(id: number, profile: UpdateChildProfileRequest): Promise<ChildProfile | undefined>;
  createChildProfile(profile: InsertChildProfile): Promise<ChildProfile>;
  getChildProfilesByUserId(userId: number): Promise<ChildProfile[]>;

  createUser(user: InsertUser): Promise<User>;
  createUserWithChildAndSession(args: {
    user: InsertUser;
    childProfile: Omit<InsertChildProfile, "userId">;
    session: InsertSession;
  }): Promise<{ user: User; childProfile: ChildProfile; session: Session }>;
  updateUser(
    id: number,
    updates: { name?: string; passwordHash?: string; displayTitle?: string | null; organization?: string | null },
  ): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUserById(id: number): Promise<User | undefined>;
  createSession(session: InsertSession): Promise<Session>;
  getSessionByToken(token: string): Promise<(Session & { user: User }) | undefined>;
  deleteSession(token: string): Promise<void>;
  deleteSessionsForUser(userId: number): Promise<void>;
  deleteExpiredSessions(now?: Date): Promise<number>;
  getFirstUser(): Promise<User | undefined>;

  deletePasswordResetTokensForUser(userId: number): Promise<void>;
  createPasswordResetToken(args: {
    userId: number;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }>;
  getPasswordResetByTokenHash(
    tokenHash: string,
  ): Promise<{ id: number; userId: number; expiresAt: Date } | undefined>;
  deletePasswordResetToken(id: number): Promise<void>;

  deletePasswordResetOtpsForUser(userId: number): Promise<void>;
  createPasswordResetOtp(args: {
    userId: number;
    otpHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }>;
  getPasswordResetOtpForUser(
    userId: number,
  ): Promise<{ id: number; otpHash: string; expiresAt: Date; attempts: number } | undefined>;
  incrementPasswordResetOtpAttempts(id: number): Promise<void>;

  createEmailDelivery(delivery: InsertEmailDelivery): Promise<EmailDelivery>;
  updateEmailDelivery(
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
  ): Promise<EmailDelivery | undefined>;
  getEmailDeliveryByProviderMessageId(providerMessageId: string): Promise<EmailDelivery | undefined>;
  createEmailDeliveryEvent(event: InsertEmailDeliveryEvent): Promise<EmailDeliveryEvent>;
  upsertMailProviderConnection(connection: InsertMailProviderConnection): Promise<MailProviderConnection>;
  getMailProviderConnectionByProviderAndMailbox(
    provider: MailProviderConnection["provider"],
    mailboxAddress: string | null,
  ): Promise<MailProviderConnection | undefined>;
  getMailProviderConnection(id: number): Promise<MailProviderConnection | undefined>;
  upsertMailbox(mailbox: InsertMailbox): Promise<Mailbox>;
  getMailboxByAddress(connectionId: number, address: string): Promise<Mailbox | undefined>;
  getMailbox(id: number): Promise<Mailbox | undefined>;
  upsertMailSyncCursor(cursor: InsertMailSyncCursor): Promise<MailSyncCursor>;
  getMailSyncCursor(connectionId: number, cursorType: string): Promise<MailSyncCursor | undefined>;
  upsertMailMessage(message: InsertMailMessage): Promise<MailMessage>;
  getMailMessageBySourceUrl(sourceMessageUrl: string): Promise<MailMessage | undefined>;
  listMailMessages(mailboxId: number, limit?: number): Promise<MailMessage[]>;
  getMailMessage(id: number): Promise<MailMessage | undefined>;
  replaceMailAttachments(messageId: number, attachments: InsertMailAttachment[]): Promise<MailAttachment[]>;
  listMailAttachments(messageId: number): Promise<MailAttachment[]>;
  upsertEmailInboxMessage(message: InsertEmailInboxMessage): Promise<EmailInboxMessage>;
  listEmailInboxMessages(limit?: number): Promise<EmailInboxMessage[]>;
  getEmailInboxMessage(id: number): Promise<EmailInboxMessage | undefined>;

  createSessionLog(log: InsertSessionLog): Promise<SessionLog>;
  getSessionLogs(childId: number, limit?: number, offset?: number): Promise<SessionLog[]>;
  getSessionLogs(
    childId: number,
    options?: { limit?: number; offset?: number; since?: Date; eventType?: string },
  ): Promise<SessionLog[]>;
  countSessionLogsByDay(
    childId: number,
    options: { since: Date; eventType?: string },
  ): Promise<Array<{ day: string; count: number }>>;

  createVoiceUsageEvent(event: InsertVoiceUsageEvent): Promise<VoiceUsageEvent>;
  listVoiceUsageEvents(childId: number, options?: { limit?: number; offset?: number }): Promise<VoiceUsageEvent[]>;
  getVoiceUsageSummary(childId: number, sampleEnrolled: boolean): Promise<VoiceUsageSummary>;
  createVoiceSystemEvent(event: InsertVoiceSystemEvent): Promise<VoiceSystemEvent>;
  getVoiceSystemSummary(): Promise<VoiceSystemSummary>;

  createAdaptiveStateSnapshot(row: InsertAdaptiveStateSnapshotRow): Promise<AdaptiveStateSnapshotRow>;
  getLatestAdaptiveStateSnapshot(childId: number): Promise<AdaptiveStateSnapshot | undefined>;
  listAdaptiveStateSnapshots(childId: number, options?: { limit?: number; offset?: number }): Promise<AdaptiveStateSnapshot[]>;
  createAdaptiveAuditEvent(row: InsertAdaptiveAuditEventRow): Promise<AdaptiveAuditEventRow>;
  listAdaptiveAuditEvents(childId: number, options?: { limit?: number; offset?: number }): Promise<AdaptiveAuditEntry[]>;
  
  getPrompts(): Promise<Prompt[]>;
  createPrompt(prompt: InsertPrompt): Promise<Prompt>;

  getLatestSkillAssessment(childId: number): Promise<SkillAssessment | undefined>;
  createSkillAssessment(assessment: InsertSkillAssessment): Promise<SkillAssessment>;
  updateLatestSkillAssessmentAiSummary(childId: number, aiSummary: string): Promise<SkillAssessment | undefined>;

  listCarePlanItems(childId: number): Promise<CarePlanItem[]>;
  replaceCarePlanItems(childId: number, items: InsertCarePlanItem[]): Promise<CarePlanItem[]>;
  appendCarePlanItems(childId: number, items: CarePlanPatchItem[]): Promise<CarePlanItem[]>;
  applyCarePlanWithOutcomeSnapshot(
    childId: number,
    items: CarePlanPatchItem[],
    snapshot: InsertOutcomeSnapshot,
  ): Promise<CarePlanItem[]>;
  recordInterventionCompletion(
    childId: number,
    completion: Omit<InsertInterventionCompletion, "childId">,
  ): Promise<InterventionCompletion>;
  getLastCompletionsByChild(childId: number): Promise<Record<string, Date>>;
  getCompletionsSince(childId: number, since: Date): Promise<InterventionCompletion[]>;
  insertOutcomeSnapshot(childId: number, snapshot: InsertOutcomeSnapshot): Promise<void>;
  listOutcomeSnapshots(childId: number, limit?: number): Promise<OutcomeSnapshot[]>;

  ingestTabletEvents(childId: number, events: InsertTabletEvent[]): Promise<{ accepted: number; deduped: number }>;
  listTabletEvents(
    childId: number,
    options?: { limit?: number; offset?: number; eventType?: TabletEvent["eventType"] },
  ): Promise<TabletEvent[]>;

  createBehaviorEvent(event: InsertBehaviorEvent): Promise<BehaviorEvent>;
  listBehaviorEvents(
    childId: number,
    options?: { limit?: number; offset?: number; severity?: BehaviorEvent["severity"] },
  ): Promise<BehaviorEvent[]>;

  getLearnerProfile(childId: number): Promise<import("@shared/schema").LearnerProfileRow | undefined>;
  upsertLearnerProfile(
    childId: number,
    profile: Omit<import("@shared/schema").InsertLearnerProfile, "childId">,
  ): Promise<import("@shared/schema").LearnerProfileRow>;
  listSkillTargets(childId: number): Promise<import("@shared/schema").SkillTargetRow[]>;
  listSkillSessionLogs(
    childId: number,
    options?: { limit?: number },
  ): Promise<import("@shared/schema").SkillSessionLogRow[]>;

  createTherapistInvite(row: {
    token: string;
    tokenHash: string;
    caregiverId: number;
    childId: number;
    inviteeEmail: string;
    expiresAt: Date;
  }): Promise<TherapistInvite>;
  getTherapistInviteByTokenHash(tokenHash: string): Promise<TherapistInvite | undefined>;
  getTherapistInviteById(id: number): Promise<TherapistInvite | undefined>;
  listTherapistInvites(caregiverId: number, childId?: number): Promise<TherapistInvite[]>;
  updateTherapistInvite(id: number, updates: Partial<TherapistInvite>): Promise<TherapistInvite | undefined>;
  createTherapistChildLink(row: {
    therapistId: number;
    childId: number;
    caregiverId: number;
    inviteId: number;
    expiresAt?: Date | null;
  }): Promise<TherapistChildLink>;
  getTherapistChildLink(therapistId: number, childId: number): Promise<TherapistChildLink | undefined>;
  revokeTherapistLink(linkId: number, revokedBy: number): Promise<void>;
  listTherapistChildLinksForTherapist(therapistId: number): Promise<TherapistChildLink[]>;
  getLinkedTherapistsForChild(childId: number): Promise<User[]>;
  getActiveChildIdsForCrisisSweep(days: number): Promise<number[]>;

  listCrisisSignalSnapshots(childId: number, limit: number): Promise<CrisisSignalSnapshot[]>;
  insertCrisisSignalSnapshot(snapshot: InsertCrisisSignalSnapshot): Promise<CrisisSignalSnapshot>;

  insertCrisisEvent(event: InsertCrisisEvent): Promise<CrisisEvent>;
  getOpenCrisisEvent(childId: number, triggerType: CrisisTriggerType): Promise<CrisisEvent | undefined>;
  getCrisisEvent(id: number): Promise<CrisisEvent | undefined>;
  listCrisisEventsForChild(childId: number): Promise<CrisisEvent[]>;
  updateCrisisEventStatus(
    id: number,
    fields: {
      status: CrisisStatus;
      acknowledgedAt?: Date | null;
      acknowledgedBy?: number | null;
      escalatedAt?: Date | null;
      escalatedBy?: number | null;
      resolvedAt?: Date | null;
      resolvedBy?: number | null;
      resolutionNote?: string | null;
      triggerPayload?: Record<string, unknown>;
    },
  ): Promise<CrisisEvent>;
  insertCrisisAlertDelivery(row: {
    crisisEventId: number;
    recipientId: number;
    channel: "in_app" | "email";
    status: "pending" | "delivered" | "failed" | "failed_permanent";
    deliveredAt?: Date | null;
    failureReason?: string | null;
    attemptCount?: number;
    lastAttemptAt?: Date | null;
  }): Promise<void>;
  updateCrisisAlertDelivery(
    crisisEventId: number,
    recipientId: number,
    channel: "in_app" | "email",
    status: "pending" | "delivered" | "failed" | "failed_permanent",
    failureReason?: string,
    attemptCount?: number,
    lastAttemptAt?: Date | null,
  ): Promise<void>;
  listFailedCrisisEmailDeliveries(): Promise<
    Array<{
      crisisEventId: number;
      recipientId: number;
      channel: string;
      status: string;
      failureReason: string | null;
      attemptCount: number;
      lastAttemptAt: Date | null;
      createdAt: Date;
    }>
  >;
  listCrisisAlertDeliveriesForRecipient(
    crisisEventId: number,
    recipientId: number,
  ): Promise<
    Array<{
      channel: "in_app" | "email";
      status: "pending" | "delivered" | "failed" | "failed_permanent";
    }>
  >;
  getCrisisSuppressionRules(childId: number): Promise<CrisisSuppressionRule[]>;
  upsertCrisisSuppressionRule(row: {
    childId: number;
    triggerType: CrisisTriggerType;
    suppressedUntil: Date;
    createdByEvent?: number;
  }): Promise<void>;

  insertOutboxEvent(row: InsertOutboxEvent): Promise<OutboxEvent>;
  /**
   * Soft-claims unpublished rows for the caller.
   * DatabaseStorage persists `claimed_at` (lease) so the claim survives transaction commit;
   * MemoryStorage uses an in-process lock set with the same lease filter.
   * Prefer `processUnpublishedOutboxBatch` for relay-style claim→publish→mark in one txn.
   */
  claimUnpublishedOutboxEvents(opts: {
    limit: number;
    maxAttempts: number;
  }): Promise<OutboxEvent[]>;
  markOutboxPublished(ids: number[], publishedAt: Date): Promise<void>;
  recordOutboxPublishFailure(id: number, error: string): Promise<void>;
  processUnpublishedOutboxBatch(
    opts: { limit: number; maxAttempts: number },
    handler: (row: OutboxEvent) => Promise<"published" | "failed">,
  ): Promise<{ published: number; failed: number }>;
}

function requireDatabase() {
  if (!db) {
    throw new Error("Database is not configured.");
  }

  return db;
}

/** Soft-claim lease window for claimUnpublishedOutboxEvents (default 30s). */
export function outboxClaimLeaseMs(): number {
  const raw = process.env.OUTBOX_CLAIM_LEASE_MS?.trim();
  if (!raw) return 30_000;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 30_000;
}

function outboxClaimEligibleWhere(maxAttempts: number) {
  const leaseCutoff = new Date(Date.now() - outboxClaimLeaseMs());
  return and(
    isNull(outboxEvents.publishedAt),
    lt(outboxEvents.attemptCount, maxAttempts),
    or(isNull(outboxEvents.claimedAt), lt(outboxEvents.claimedAt, leaseCutoff)),
  );
}

function percentile(values: number[], pct: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return sorted[idx] ?? null;
}

function summarizeVoiceUsageEvents(
  events: VoiceUsageEvent[],
  sampleEnrolled: boolean,
): VoiceUsageSummary {
  const providerCounts: VoiceUsageSummary["providerCounts"] = {
    browser: 0,
    server: 0,
    unknown: 0,
  };
  let requestCount = 0;
  let successCount = 0;
  let failureCount = 0;
  let fallbackCount = 0;
  let lastEventAt: Date | null = null;
  const serverLatencies: number[] = [];

  for (const event of events) {
    providerCounts[event.provider] = (providerCounts[event.provider] ?? 0) + 1;
    if (event.eventType === "tts_requested") requestCount += 1;
    if (event.eventType === "tts_succeeded") successCount += 1;
    if (event.eventType === "tts_failed") failureCount += 1;
    if (event.eventType === "fallback_used") fallbackCount += 1;
    if (event.provider === "server" && event.latencyMs != null && event.eventType === "tts_succeeded") {
      serverLatencies.push(event.latencyMs);
    }
    if (!lastEventAt || new Date(event.createdAt) > lastEventAt) {
      lastEventAt = new Date(event.createdAt);
    }
  }

  return {
    sampleEnrolled,
    requestCount,
    successCount,
    failureCount,
    fallbackCount,
    providerCounts,
    serverLatencyP50Ms: percentile(serverLatencies, 50),
    serverLatencyP95Ms: percentile(serverLatencies, 95),
    lastEventAt,
  };
}

function summarizeVoiceSystemEvents(events: VoiceSystemEvent[]): VoiceSystemSummary {
  let requestCompletedCount = 0;
  let providerUnavailableCount = 0;
  let upstreamFailureCount = 0;
  let consentBlockedCount = 0;
  let streamFailedCount = 0;
  let lastEventAt: Date | null = null;
  const serverLatencies: number[] = [];

  for (const event of events) {
    if (event.eventType === "request_completed") requestCompletedCount += 1;
    if (event.eventType === "provider_unavailable") providerUnavailableCount += 1;
    if (event.eventType === "upstream_failed") upstreamFailureCount += 1;
    if (event.eventType === "consent_blocked") consentBlockedCount += 1;
    if (event.eventType === "stream_failed") streamFailedCount += 1;
    if (event.eventType === "request_completed" && event.latencyMs != null) {
      serverLatencies.push(event.latencyMs);
    }
    if (!lastEventAt || new Date(event.createdAt) > lastEventAt) {
      lastEventAt = new Date(event.createdAt);
    }
  }

  return {
    requestCompletedCount,
    providerUnavailableCount,
    upstreamFailureCount,
    consentBlockedCount,
    streamFailedCount,
    serverLatencyP50Ms: percentile(serverLatencies, 50),
    serverLatencyP95Ms: percentile(serverLatencies, 95),
    lastEventAt,
  };
}

export class DatabaseStorage implements IStorage {
  async getChildProfile(id: number): Promise<ChildProfile | undefined> {
    const database = requireDatabase();
    const [profile] = await database
      .select()
      .from(childProfiles)
      .where(eq(childProfiles.id, id));
    return profile;
  }

  async updateChildProfile(id: number, updates: UpdateChildProfileRequest): Promise<ChildProfile | undefined> {
    const database = requireDatabase();
    /** drizzle-zod infers jsonb nested fields as `unknown`; column type is CommunicationBoardSettings */
    const [profile] = await database
      .update(childProfiles)
      .set(updates as Partial<ChildProfile>)
      .where(eq(childProfiles.id, id))
      .returning();
    return profile;
  }

  async createChildProfile(profile: InsertChildProfile): Promise<ChildProfile> {
    const database = requireDatabase();
    const [newProfile] = await database.insert(childProfiles).values({
      ...profile,
      userId: profile.userId ?? null,
      communicationBoard: (profile.communicationBoard ?? { icons: {} }) as CommunicationBoardSettings,
    }).returning();
    return newProfile;
  }

  async getChildProfilesByUserId(userId: number): Promise<ChildProfile[]> {
    const database = requireDatabase();
    return await database.select().from(childProfiles).where(eq(childProfiles.userId, userId));
  }

  async createUser(user: InsertUser): Promise<User> {
    const database = requireDatabase();
    const [newUser] = await database.insert(users).values(user).returning();
    return newUser;
  }

  async createUserWithChildAndSession(args: {
    user: InsertUser;
    childProfile: Omit<InsertChildProfile, "userId">;
    session: InsertSession;
  }): Promise<{ user: User; childProfile: ChildProfile; session: Session }> {
    const database = requireDatabase();
    return await database.transaction(async (tx) => {
      const [newUser] = await tx.insert(users).values(args.user).returning();
      const [newChild] = await tx
        .insert(childProfiles)
        .values({
          ...args.childProfile,
          userId: newUser.id,
          communicationBoard: (args.childProfile.communicationBoard ?? { icons: {} }) as CommunicationBoardSettings,
        })
        .returning();
      const [newSession] = await tx
        .insert(sessions)
        .values({ ...args.session, userId: newUser.id, token: hashToken(args.session.token) })
        .returning();
      return { user: newUser, childProfile: newChild, session: newSession };
    });
  }

  async updateUser(
    id: number,
    updates: { name?: string; passwordHash?: string; displayTitle?: string | null; organization?: string | null },
  ): Promise<User | undefined> {
    const database = requireDatabase();
    const [updated] = await database.update(users).set(updates).where(eq(users.id, id)).returning();
    return updated;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const database = requireDatabase();
    const [u] = await database.select().from(users).where(eq(users.email, email.toLowerCase()));
    return u;
  }

  async getUserById(id: number): Promise<User | undefined> {
    const database = requireDatabase();
    const [u] = await database.select().from(users).where(eq(users.id, id));
    return u;
  }

  async createSession(session: InsertSession): Promise<Session> {
    const database = requireDatabase();
    const [newSession] = await database
      .insert(sessions)
      .values({ ...session, token: hashToken(session.token) })
      .returning();
    return newSession;
  }

  async getSessionByToken(token: string): Promise<(Session & { user: User }) | undefined> {
    const database = requireDatabase();
    const hashed = hashToken(token);
    const rows = await database
      .select()
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.token, hashed));
    const row = rows[0];
    if (!row) return undefined;
    const sess = row.sessions;
    if (new Date(sess.expiresAt) < new Date()) return undefined;
    return { ...sess, user: row.users };
  }

  async deleteSession(token: string): Promise<void> {
    const database = requireDatabase();
    await database.delete(sessions).where(eq(sessions.token, hashToken(token)));
  }

  async deleteSessionsForUser(userId: number): Promise<void> {
    const database = requireDatabase();
    await database.delete(sessions).where(eq(sessions.userId, userId));
  }

  async deleteExpiredSessions(now?: Date): Promise<number> {
    const database = requireDatabase();
    const cutoff = now ?? new Date();
    const result = await database
      .delete(sessions)
      .where(lt(sessions.expiresAt, cutoff))
      .returning({ id: sessions.id });
    return result.length;
  }

  async getFirstUser(): Promise<User | undefined> {
    const database = requireDatabase();
    const [u] = await database.select().from(users).limit(1);
    return u;
  }

  async deletePasswordResetTokensForUser(userId: number): Promise<void> {
    const database = requireDatabase();
    await database.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
  }

  async createPasswordResetToken(args: {
    userId: number;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }> {
    const database = requireDatabase();
    const [row] = await database
      .insert(passwordResetTokens)
      .values({
        userId: args.userId,
        tokenHash: args.tokenHash,
        expiresAt: args.expiresAt,
      })
      .returning({ id: passwordResetTokens.id });
    return row;
  }

  async getPasswordResetByTokenHash(
    tokenHash: string,
  ): Promise<{ id: number; userId: number; expiresAt: Date } | undefined> {
    const database = requireDatabase();
    const [row] = await database
      .select({
        id: passwordResetTokens.id,
        userId: passwordResetTokens.userId,
        expiresAt: passwordResetTokens.expiresAt,
      })
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.tokenHash, tokenHash));
    return row;
  }

  async deletePasswordResetToken(id: number): Promise<void> {
    const database = requireDatabase();
    await database.delete(passwordResetTokens).where(eq(passwordResetTokens.id, id));
  }

  async deletePasswordResetOtpsForUser(userId: number): Promise<void> {
    const database = requireDatabase();
    await database.delete(passwordResetOtps).where(eq(passwordResetOtps.userId, userId));
  }

  async createPasswordResetOtp(args: {
    userId: number;
    otpHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }> {
    const database = requireDatabase();
    const [row] = await database
      .insert(passwordResetOtps)
      .values({
        userId: args.userId,
        otpHash: args.otpHash,
        expiresAt: args.expiresAt,
        attempts: 0,
      })
      .returning({ id: passwordResetOtps.id });
    return row;
  }

  async getPasswordResetOtpForUser(
    userId: number,
  ): Promise<{ id: number; otpHash: string; expiresAt: Date; attempts: number } | undefined> {
    const database = requireDatabase();
    const [row] = await database
      .select({
        id: passwordResetOtps.id,
        otpHash: passwordResetOtps.otpHash,
        expiresAt: passwordResetOtps.expiresAt,
        attempts: passwordResetOtps.attempts,
      })
      .from(passwordResetOtps)
      .where(eq(passwordResetOtps.userId, userId))
      .orderBy(desc(passwordResetOtps.id))
      .limit(1);
    return row;
  }

  async incrementPasswordResetOtpAttempts(id: number): Promise<void> {
    const database = requireDatabase();
    const [row] = await database
      .select({ attempts: passwordResetOtps.attempts })
      .from(passwordResetOtps)
      .where(eq(passwordResetOtps.id, id));
    if (!row) return;
    await database
      .update(passwordResetOtps)
      .set({ attempts: row.attempts + 1 })
      .where(eq(passwordResetOtps.id, id));
  }

  async createEmailDelivery(delivery: InsertEmailDelivery): Promise<EmailDelivery> {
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

  async updateEmailDelivery(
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

  async getEmailDeliveryByProviderMessageId(providerMessageId: string): Promise<EmailDelivery | undefined> {
    const database = requireDatabase();
    const [row] = await database
      .select()
      .from(emailDeliveries)
      .where(eq(emailDeliveries.providerMessageId, providerMessageId))
      .limit(1);
    return row;
  }

  async createEmailDeliveryEvent(event: InsertEmailDeliveryEvent): Promise<EmailDeliveryEvent> {
    const database = requireDatabase();
    const [row] = await database.insert(emailDeliveryEvents).values(event).returning();
    return row;
  }

  async upsertMailProviderConnection(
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

  async getMailProviderConnectionByProviderAndMailbox(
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

  async getMailProviderConnection(id: number): Promise<MailProviderConnection | undefined> {
    const database = requireDatabase();
    const [row] = await database
      .select()
      .from(mailProviderConnections)
      .where(eq(mailProviderConnections.id, id))
      .limit(1);
    return row;
  }

  async upsertMailbox(mailbox: InsertMailbox): Promise<Mailbox> {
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

  async getMailboxByAddress(connectionId: number, address: string): Promise<Mailbox | undefined> {
    const database = requireDatabase();
    const [row] = await database
      .select()
      .from(mailboxes)
      .where(and(eq(mailboxes.connectionId, connectionId), eq(mailboxes.address, address)))
      .limit(1);
    return row;
  }

  async getMailbox(id: number): Promise<Mailbox | undefined> {
    const database = requireDatabase();
    const [row] = await database.select().from(mailboxes).where(eq(mailboxes.id, id)).limit(1);
    return row;
  }

  async upsertMailSyncCursor(cursor: InsertMailSyncCursor): Promise<MailSyncCursor> {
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

  async getMailSyncCursor(connectionId: number, cursorType: string): Promise<MailSyncCursor | undefined> {
    const database = requireDatabase();
    const [row] = await database
      .select()
      .from(mailSyncCursors)
      .where(and(eq(mailSyncCursors.connectionId, connectionId), eq(mailSyncCursors.cursorType, cursorType)))
      .limit(1);
    return row;
  }

  async upsertMailMessage(message: InsertMailMessage): Promise<MailMessage> {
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

  async getMailMessageBySourceUrl(sourceMessageUrl: string): Promise<MailMessage | undefined> {
    const database = requireDatabase();
    const [row] = await database
      .select()
      .from(mailMessages)
      .where(eq(mailMessages.sourceMessageUrl, sourceMessageUrl))
      .limit(1);
    return row;
  }

  async listMailMessages(mailboxId: number, limit = 50): Promise<MailMessage[]> {
    const database = requireDatabase();
    return database
      .select()
      .from(mailMessages)
      .where(eq(mailMessages.mailboxId, mailboxId))
      .orderBy(desc(mailMessages.receivedAt), desc(mailMessages.id))
      .limit(limit);
  }

  async getMailMessage(id: number): Promise<MailMessage | undefined> {
    const database = requireDatabase();
    const [row] = await database.select().from(mailMessages).where(eq(mailMessages.id, id)).limit(1);
    return row;
  }

  async replaceMailAttachments(messageId: number, attachments: InsertMailAttachment[]): Promise<MailAttachment[]> {
    const database = requireDatabase();
    await database.delete(mailAttachments).where(eq(mailAttachments.messageId, messageId));
    if (attachments.length === 0) return [];
    return database
      .insert(mailAttachments)
      .values(attachments.map((attachment) => ({ ...attachment, messageId })))
      .returning();
  }

  async listMailAttachments(messageId: number): Promise<MailAttachment[]> {
    const database = requireDatabase();
    return database
      .select()
      .from(mailAttachments)
      .where(eq(mailAttachments.messageId, messageId))
      .orderBy(desc(mailAttachments.id));
  }

  async upsertEmailInboxMessage(message: InsertEmailInboxMessage): Promise<EmailInboxMessage> {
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

  async listEmailInboxMessages(limit = 50): Promise<EmailInboxMessage[]> {
    const database = requireDatabase();
    return database
      .select()
      .from(emailInboxMessages)
      .orderBy(desc(emailInboxMessages.receivedAt), desc(emailInboxMessages.id))
      .limit(limit);
  }

  async getEmailInboxMessage(id: number): Promise<EmailInboxMessage | undefined> {
    const database = requireDatabase();
    const [row] = await database.select().from(emailInboxMessages).where(eq(emailInboxMessages.id, id)).limit(1);
    return row;
  }

  async createSessionLog(log: InsertSessionLog): Promise<SessionLog> {
    const database = requireDatabase();
    const [newLog] = await database.insert(sessionLogs).values(log).returning();
    return newLog;
  }

  async getSessionLogs(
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
    if (since) predicates.push(gte(sessionLogs.createdAt, since));
    if (eventType) predicates.push(eq(sessionLogs.eventType, eventType));

    return await database
      .select()
      .from(sessionLogs)
      .where(and(...predicates))
      .orderBy(desc(sessionLogs.createdAt), desc(sessionLogs.id))
      .limit(limit)
      .offset(offset);
  }

  async countSessionLogsByDay(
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

  async createVoiceUsageEvent(event: InsertVoiceUsageEvent): Promise<VoiceUsageEvent> {
    const database = requireDatabase();
    const [row] = await database.insert(voiceUsageEvents).values(event).returning();
    return row;
  }

  async listVoiceUsageEvents(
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

  async getVoiceUsageSummary(childId: number, sampleEnrolled: boolean): Promise<VoiceUsageSummary> {
    const database = requireDatabase();
    const rows = await database
      .select()
      .from(voiceUsageEvents)
      .where(eq(voiceUsageEvents.childId, childId));
    return summarizeVoiceUsageEvents(rows, sampleEnrolled);
  }

  async createVoiceSystemEvent(event: InsertVoiceSystemEvent): Promise<VoiceSystemEvent> {
    const database = requireDatabase();
    const [row] = await database.insert(voiceSystemEvents).values(event).returning();
    return row;
  }

  async getVoiceSystemSummary(): Promise<VoiceSystemSummary> {
    const database = requireDatabase();
    const rows = await database.select().from(voiceSystemEvents);
    return summarizeVoiceSystemEvents(rows);
  }

  async createAdaptiveStateSnapshot(
    row: InsertAdaptiveStateSnapshotRow,
  ): Promise<AdaptiveStateSnapshotRow> {
    const database = requireDatabase();
    const [created] = await database.insert(adaptiveStateSnapshots).values(row).returning();
    return created;
  }

  async getLatestAdaptiveStateSnapshot(childId: number): Promise<AdaptiveStateSnapshot | undefined> {
    const database = requireDatabase();
    const [row] = await database
      .select({ snapshot: adaptiveStateSnapshots.snapshot })
      .from(adaptiveStateSnapshots)
      .where(eq(adaptiveStateSnapshots.childId, childId))
      .orderBy(desc(adaptiveStateSnapshots.sequenceNumber), desc(adaptiveStateSnapshots.id))
      .limit(1);
    return row?.snapshot;
  }

  async listAdaptiveStateSnapshots(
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

  async createAdaptiveAuditEvent(
    row: InsertAdaptiveAuditEventRow,
  ): Promise<AdaptiveAuditEventRow> {
    const database = requireDatabase();
    const [created] = await database.insert(adaptiveAuditEvents).values(row).returning();
    return created;
  }

  async listAdaptiveAuditEvents(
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

  async getPrompts(): Promise<Prompt[]> {
    const database = requireDatabase();
    return await database.select().from(prompts).orderBy(prompts.id);
  }

  async createPrompt(prompt: InsertPrompt): Promise<Prompt> {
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

  async getLatestSkillAssessment(childId: number): Promise<SkillAssessment | undefined> {
    const database = requireDatabase();
    const [latest] = await database
      .select()
      .from(skillAssessments)
      .where(eq(skillAssessments.childId, childId))
      .orderBy(desc(skillAssessments.completedAt), desc(skillAssessments.id))
      .limit(1);
    return latest;
  }

  async updateLatestSkillAssessmentAiSummary(childId: number, aiSummary: string): Promise<SkillAssessment | undefined> {
    const database = requireDatabase();
    const [latest] = await database
      .select({ id: skillAssessments.id })
      .from(skillAssessments)
      .where(eq(skillAssessments.childId, childId))
      .orderBy(desc(skillAssessments.completedAt), desc(skillAssessments.id))
      .limit(1);

    if (!latest) return undefined;

    const [updated] = await database
      .update(skillAssessments)
      .set({ aiSummary })
      .where(eq(skillAssessments.id, latest.id))
      .returning();

    return updated;
  }

  async createSkillAssessment(assessment: InsertSkillAssessment): Promise<SkillAssessment> {
    const database = requireDatabase();
    const [newAssessment] = await database
      .insert(skillAssessments)
      .values({
        ...assessment,
        domainScores: assessment.domainScores as AssessmentDomainScores,
      })
      .returning();
    return newAssessment;
  }

  async listCarePlanItems(childId: number): Promise<CarePlanItem[]> {
    const database = requireDatabase();
    return await database
      .select()
      .from(carePlanItems)
      .where(eq(carePlanItems.childId, childId))
      .orderBy(carePlanItems.reviewDate);
  }

  async replaceCarePlanItems(childId: number, items: InsertCarePlanItem[]): Promise<CarePlanItem[]> {
    const database = requireDatabase();
    await database.delete(carePlanItems).where(eq(carePlanItems.childId, childId));
    const rows = await database.insert(carePlanItems).values(items.map((item) => ({ ...item, childId }))).returning();
    return rows;
  }

  async appendCarePlanItems(childId: number, items: CarePlanPatchItem[]): Promise<CarePlanItem[]> {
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

  async applyCarePlanWithOutcomeSnapshot(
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

  async recordInterventionCompletion(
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

  async getLastCompletionsByChild(childId: number): Promise<Record<string, Date>> {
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

  async getCompletionsSince(childId: number, since: Date): Promise<InterventionCompletion[]> {
    const database = requireDatabase();
    return await database
      .select()
      .from(interventionCompletions)
      .where(and(eq(interventionCompletions.childId, childId), gte(interventionCompletions.completedAt, since)))
      .orderBy(desc(interventionCompletions.completedAt));
  }

  async insertOutcomeSnapshot(childId: number, snapshot: InsertOutcomeSnapshot): Promise<void> {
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

  async listOutcomeSnapshots(childId: number, limit = 50): Promise<OutcomeSnapshot[]> {
    const database = requireDatabase();
    return await database
      .select()
      .from(outcomeSnapshots)
      .where(eq(outcomeSnapshots.childId, childId))
      .orderBy(desc(outcomeSnapshots.snapshotAt))
      .limit(limit);
  }

  async ingestTabletEvents(childId: number, events: InsertTabletEvent[]): Promise<{ accepted: number; deduped: number }> {
    const database = requireDatabase();
    let accepted = 0;
    let deduped = 0;

    for (const e of events) {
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
    }

    return { accepted, deduped };
  }

  async listTabletEvents(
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

  async createBehaviorEvent(event: InsertBehaviorEvent): Promise<BehaviorEvent> {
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

  async listBehaviorEvents(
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

  async getLearnerProfile(childId: number): Promise<LearnerProfileRow | undefined> {
    const database = requireDatabase();
    const [row] = await database.select().from(learnerProfiles).where(eq(learnerProfiles.childId, childId)).limit(1);
    return row;
  }

  async upsertLearnerProfile(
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

  async listSkillTargets(childId: number): Promise<SkillTargetRow[]> {
    const database = requireDatabase();
    return database.select().from(skillTargets).where(eq(skillTargets.childId, childId));
  }

  async listSkillSessionLogs(childId: number, options?: { limit?: number }): Promise<SkillSessionLogRow[]> {
    const database = requireDatabase();
    const limit = Math.max(1, Math.min(200, options?.limit ?? 200));
    return database
      .select()
      .from(skillSessionLogs)
      .where(eq(skillSessionLogs.childId, childId))
      .orderBy(desc(skillSessionLogs.occurredAt))
      .limit(limit);
  }

  async createTherapistInvite(row: Parameters<IStorage["createTherapistInvite"]>[0]) {
    return phase4Db.dbCreateTherapistInvite(requireDatabase(), row);
  }
  async getTherapistInviteByTokenHash(tokenHash: string) {
    return phase4Db.dbGetTherapistInviteByTokenHash(requireDatabase(), tokenHash);
  }
  async getTherapistInviteById(id: number) {
    return phase4Db.dbGetTherapistInviteById(requireDatabase(), id);
  }
  async listTherapistInvites(caregiverId: number, childId?: number) {
    return phase4Db.dbListTherapistInvites(requireDatabase(), caregiverId, childId);
  }
  async updateTherapistInvite(id: number, updates: Partial<TherapistInvite>) {
    return phase4Db.dbUpdateTherapistInvite(requireDatabase(), id, updates);
  }
  async createTherapistChildLink(row: Parameters<IStorage["createTherapistChildLink"]>[0]) {
    return phase4Db.dbCreateTherapistChildLink(requireDatabase(), row);
  }
  async getTherapistChildLink(therapistId: number, childId: number) {
    return phase4Db.dbGetTherapistChildLink(requireDatabase(), therapistId, childId);
  }
  async revokeTherapistLink(linkId: number, revokedBy: number) {
    return phase4Db.dbRevokeTherapistLink(requireDatabase(), linkId, revokedBy);
  }
  async listTherapistChildLinksForTherapist(therapistId: number) {
    return phase4Db.dbListTherapistChildLinks(requireDatabase(), therapistId);
  }
  async getLinkedTherapistsForChild(childId: number) {
    return phase4Db.dbGetLinkedTherapistsForChild(requireDatabase(), childId);
  }
  async getActiveChildIdsForCrisisSweep(days: number) {
    return phase4Db.dbGetActiveChildIdsForCrisisSweep(requireDatabase(), days);
  }
  async listCrisisSignalSnapshots(childId: number, limit: number) {
    return phase4Db.dbListCrisisSignalSnapshots(requireDatabase(), childId, limit);
  }
  async insertCrisisSignalSnapshot(snapshot: InsertCrisisSignalSnapshot) {
    return phase4Db.dbInsertCrisisSignalSnapshot(requireDatabase(), snapshot);
  }
  async insertCrisisEvent(event: InsertCrisisEvent) {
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
  async getOpenCrisisEvent(childId: number, triggerType: CrisisTriggerType) {
    return phase4Db.dbGetOpenCrisisEvent(requireDatabase(), childId, triggerType);
  }
  async getCrisisEvent(id: number) {
    return phase4Db.dbGetCrisisEvent(requireDatabase(), id);
  }
  async listCrisisEventsForChild(childId: number) {
    return phase4Db.dbListCrisisEventsForChild(requireDatabase(), childId);
  }
  async updateCrisisEventStatus(id: number, fields: Parameters<IStorage["updateCrisisEventStatus"]>[1]) {
    return phase4Db.dbUpdateCrisisEventStatus(requireDatabase(), id, fields);
  }
  async insertCrisisAlertDelivery(row: Parameters<IStorage["insertCrisisAlertDelivery"]>[0]) {
    return phase4Db.dbInsertCrisisAlertDelivery(requireDatabase(), row);
  }
  async updateCrisisAlertDelivery(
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
  async listFailedCrisisEmailDeliveries() {
    return phase4Db.dbListFailedCrisisEmailDeliveries(requireDatabase());
  }
  async listCrisisAlertDeliveriesForRecipient(crisisEventId: number, recipientId: number) {
    return phase4Db.dbListCrisisAlertDeliveriesForRecipient(requireDatabase(), crisisEventId, recipientId);
  }
  async getCrisisSuppressionRules(childId: number) {
    return phase4Db.dbGetCrisisSuppressionRules(requireDatabase(), childId);
  }
  async upsertCrisisSuppressionRule(row: Parameters<IStorage["upsertCrisisSuppressionRule"]>[0]) {
    return phase4Db.dbUpsertCrisisSuppressionRule(requireDatabase(), row);
  }

  async insertOutboxEvent(row: InsertOutboxEvent): Promise<OutboxEvent> {
    const database = requireDatabase();
    const [created] = await database.insert(outboxEvents).values(row).returning();
    return created;
  }

  async claimUnpublishedOutboxEvents(opts: {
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

  async markOutboxPublished(ids: number[], publishedAt: Date): Promise<void> {
    if (ids.length === 0) return;
    const database = requireDatabase();
    await database
      .update(outboxEvents)
      .set({ publishedAt, claimedAt: null })
      .where(sql`${outboxEvents.id} IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
  }

  async recordOutboxPublishFailure(id: number, error: string): Promise<void> {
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

  async processUnpublishedOutboxBatch(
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
}

export class MemoryStorage implements IStorage {
  private childProfiles = new Map<number, ChildProfile>();
  private sessionLogs: SessionLog[] = [];
  private adaptiveStateSnapshots: AdaptiveStateSnapshot[] = [];
  private adaptiveAuditEvents: AdaptiveAuditEntry[] = [];
  private voiceUsageEvents: VoiceUsageEvent[] = [];
  private voiceSystemEvents: VoiceSystemEvent[] = [];
  private emailDeliveries = new Map<number, EmailDelivery>();
  private emailDeliveryEvents: EmailDeliveryEvent[] = [];
  private mailProviderConnections = new Map<number, MailProviderConnection>();
  private mailboxes = new Map<number, Mailbox>();
  private mailSyncCursors = new Map<number, MailSyncCursor>();
  private mailMessages = new Map<number, MailMessage>();
  private mailAttachments = new Map<number, MailAttachment>();
  private emailInboxMessages = new Map<number, EmailInboxMessage>();
  private prompts: Prompt[] = [];
  private users = new Map<number, User>();
  private sessions = new Map<string, Session & { user: User }>();
  private nextChildProfileId = 1;
  private nextSessionLogId = 1;
  private nextAdaptiveStateSnapshotId = 1;
  private nextAdaptiveAuditEventId = 1;
  private nextVoiceUsageEventId = 1;
  private nextVoiceSystemEventId = 1;
  private nextEmailDeliveryId = 1;
  private nextEmailDeliveryEventId = 1;
  private nextMailProviderConnectionId = 1;
  private nextMailboxId = 1;
  private nextMailSyncCursorId = 1;
  private nextMailMessageId = 1;
  private nextMailAttachmentId = 1;
  private nextEmailInboxMessageId = 1;
  private nextPromptId = 1;
  private nextUserId = 1;
  private nextSessionId = 1;
  private skillAssessments: SkillAssessment[] = [];
  private nextSkillAssessmentId = 1;
  private carePlanItems: CarePlanItem[] = [];
  private nextCarePlanItemId = 1;
  private interventionCompletionsList: InterventionCompletion[] = [];
  private nextInterventionCompletionId = 1;
  private outcomeSnapshotsList: Array<{
    id: number;
    childId: number;
    snapshotAt: Date;
    windowDays: number;
    patternIds: string[];
    severityCounts: { low: number; medium: number; high: number };
    abcEventCount: number;
    recommendationIds: string[];
    adherence7d: number | null;
    createdAt: Date;
  }> = [];
  private nextOutcomeSnapshotId = 1;
  private therapistInvitesList: TherapistInvite[] = [];
  private nextTherapistInviteId = 1;
  private therapistChildLinksList: TherapistChildLink[] = [];
  private nextTherapistChildLinkId = 1;
  private crisisEventsList: CrisisEvent[] = [];
  private nextCrisisEventId = 1;
  private crisisAlertDeliveriesList: Array<{
    id: number;
    crisisEventId: number;
    recipientId: number;
    channel: string;
    status: string;
    deliveredAt: Date | null;
    failureReason: string | null;
    attemptCount: number;
    lastAttemptAt: Date | null;
    createdAt: Date;
  }> = [];
  private nextCrisisAlertDeliveryId = 1;
  private crisisSuppressionRulesList: CrisisSuppressionRule[] = [];
  private crisisSignalSnapshotsList: CrisisSignalSnapshot[] = [];
  private nextCrisisSignalSnapshotId = 1;
  private learnerProfilesMap = new Map<number, LearnerProfileRow>();
  private skillTargetsList: SkillTargetRow[] = [];
  private skillSessionLogsList: SkillSessionLogRow[] = [];
  private nextSkillTargetId = 1;
  private nextSkillSessionLogId = 1;
  private nextCrisisSuppressionRuleId = 1;
  private tabletEvents: TabletEvent[] = [];
  private nextTabletEventId = 1;
  private behaviorEvents: BehaviorEvent[] = [];
  private nextBehaviorEventId = 1;
  private outboxEventsList: OutboxEvent[] = [];
  private nextOutboxEventId = 1;
  private outboxLockedIds = new Set<number>();
  /** tokenHash -> { id, userId, expiresAt } */
  private passwordResets = new Map<
    string,
    { id: number; userId: number; expiresAt: Date }
  >();
  private nextPasswordResetId = 1;
  /** userId -> latest OTP row */
  private passwordResetOtpsByUser = new Map<
    number,
    { id: number; otpHash: string; expiresAt: Date; attempts: number }
  >();
  private nextPasswordResetOtpId = 1;

  async getChildProfile(id: number): Promise<ChildProfile | undefined> {
    return this.childProfiles.get(id);
  }

  async updateChildProfile(
    id: number,
    updates: UpdateChildProfileRequest,
  ): Promise<ChildProfile | undefined> {
    const existing = this.childProfiles.get(id);
    if (!existing) {
      return undefined;
    }

    const updated: ChildProfile = {
      ...existing,
      ...updates,
      sensoryPreferences:
        updates.sensoryPreferences ?? existing.sensoryPreferences ?? null,
      communicationBoard: (updates.communicationBoard !== undefined
        ? updates.communicationBoard
        : (existing.communicationBoard ?? { icons: {} })) as CommunicationBoardSettings,
    };

    this.childProfiles.set(id, updated);
    return updated;
  }

  async createChildProfile(profile: InsertChildProfile): Promise<ChildProfile> {
    const newProfile: ChildProfile = {
      id: this.nextChildProfileId++,
      userId: profile.userId ?? null,
      name: profile.name,
      avatar: profile.avatar ?? "default-avatar.png",
      theme: profile.theme ?? "calm",
      complexityLevel: profile.complexityLevel ?? 1,
      interfaceType: profile.interfaceType ?? "hybrid",
      sensoryPreferences:
        profile.sensoryPreferences ?? {
          sound: true,
          vibration: true,
          visualFeedback: true,
        },
      communicationBoard: (profile.communicationBoard ?? { icons: {} }) as CommunicationBoardSettings,
    };
    this.childProfiles.set(newProfile.id, newProfile);
    return newProfile;
  }

  async getChildProfilesByUserId(userId: number): Promise<ChildProfile[]> {
    return Array.from(this.childProfiles.values()).filter((c) => c.userId === userId);
  }

  async createUser(user: InsertUser): Promise<User> {
    const newUser: User = {
      id: this.nextUserId++,
      email: user.email.toLowerCase(),
      passwordHash: user.passwordHash,
      name: user.name ?? "Caregiver",
      role: (user as InsertUser & { role?: User["role"] }).role ?? "caregiver",
      displayTitle: (user as InsertUser & { displayTitle?: string | null }).displayTitle ?? null,
      organization: (user as InsertUser & { organization?: string | null }).organization ?? null,
      createdAt: new Date(),
    };
    this.users.set(newUser.id, newUser);
    return newUser;
  }

  async createUserWithChildAndSession(args: {
    user: InsertUser;
    childProfile: Omit<InsertChildProfile, "userId">;
    session: InsertSession;
  }): Promise<{ user: User; childProfile: ChildProfile; session: Session }> {
    const user = await this.createUser(args.user);
    const childProfile = await this.createChildProfile({ ...args.childProfile, userId: user.id });
    const session = await this.createSession({ ...args.session, userId: user.id });
    return { user, childProfile, session };
  }

  async updateUser(
    id: number,
    updates: { name?: string; passwordHash?: string; displayTitle?: string | null; organization?: string | null },
  ): Promise<User | undefined> {
    const u = this.users.get(id);
    if (!u) return undefined;
    const updated = { ...u, ...updates };
    this.users.set(id, updated);
    return updated;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find((u) => u.email === email.toLowerCase());
  }

  async getUserById(id: number): Promise<User | undefined> {
    return this.users.get(id);
  }

  async createSession(session: InsertSession): Promise<Session> {
    const user = this.users.get(session.userId);
    if (!user) throw new Error("User not found");
    const newSession: Session = {
      id: this.nextSessionId++,
      userId: session.userId,
      token: hashToken(session.token),
      expiresAt: new Date(session.expiresAt),
      createdAt: new Date(),
    };
    this.sessions.set(newSession.token, { ...newSession, user });
    return newSession;
  }

  async getSessionByToken(token: string): Promise<(Session & { user: User }) | undefined> {
    const s = this.sessions.get(hashToken(token));
    if (!s || new Date(s.expiresAt) < new Date()) return undefined;
    return s;
  }

  async deleteSession(token: string): Promise<void> {
    this.sessions.delete(hashToken(token));
  }

  async deleteSessionsForUser(userId: number): Promise<void> {
    for (const [key, sess] of Array.from(this.sessions.entries())) {
      if (sess.userId === userId) this.sessions.delete(key);
    }
  }

  async deleteExpiredSessions(now?: Date): Promise<number> {
    const cutoff = now ?? new Date();
    let removed = 0;
    for (const [token, sess] of Array.from(this.sessions.entries())) {
      if (new Date(sess.expiresAt) < cutoff) {
        this.sessions.delete(token);
        removed += 1;
      }
    }
    return removed;
  }

  async getFirstUser(): Promise<User | undefined> {
    return Array.from(this.users.values())[0];
  }

  async deletePasswordResetTokensForUser(userId: number): Promise<void> {
    for (const [hash, row] of Array.from(this.passwordResets.entries())) {
      if (row.userId === userId) this.passwordResets.delete(hash);
    }
  }

  async createPasswordResetToken(args: {
    userId: number;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }> {
    const id = this.nextPasswordResetId++;
    this.passwordResets.set(args.tokenHash, {
      id,
      userId: args.userId,
      expiresAt: new Date(args.expiresAt),
    });
    return { id };
  }

  async getPasswordResetByTokenHash(
    tokenHash: string,
  ): Promise<{ id: number; userId: number; expiresAt: Date } | undefined> {
    return this.passwordResets.get(tokenHash);
  }

  async deletePasswordResetToken(id: number): Promise<void> {
    for (const [hash, row] of Array.from(this.passwordResets.entries())) {
      if (row.id === id) {
        this.passwordResets.delete(hash);
        return;
      }
    }
  }

  async deletePasswordResetOtpsForUser(userId: number): Promise<void> {
    this.passwordResetOtpsByUser.delete(userId);
  }

  async createPasswordResetOtp(args: {
    userId: number;
    otpHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }> {
    const id = this.nextPasswordResetOtpId++;
    this.passwordResetOtpsByUser.set(args.userId, {
      id,
      otpHash: args.otpHash,
      expiresAt: new Date(args.expiresAt),
      attempts: 0,
    });
    return { id };
  }

  async getPasswordResetOtpForUser(
    userId: number,
  ): Promise<{ id: number; otpHash: string; expiresAt: Date; attempts: number } | undefined> {
    return this.passwordResetOtpsByUser.get(userId);
  }

  async incrementPasswordResetOtpAttempts(id: number): Promise<void> {
    for (const [uid, row] of Array.from(this.passwordResetOtpsByUser.entries())) {
      if (row.id === id) {
        this.passwordResetOtpsByUser.set(uid, { ...row, attempts: row.attempts + 1 });
        return;
      }
    }
  }

  async createEmailDelivery(delivery: InsertEmailDelivery): Promise<EmailDelivery> {
    const row: EmailDelivery = {
      id: this.nextEmailDeliveryId++,
      userId: delivery.userId ?? null,
      purpose: delivery.purpose,
      provider: delivery.provider ?? "mailgun",
      recipient: delivery.recipient,
      subject: delivery.subject,
      providerMessageId: delivery.providerMessageId ?? null,
      status: delivery.status ?? "queued",
      failureReason: delivery.failureReason ?? null,
      accepted: delivery.accepted ?? [],
      rejected: delivery.rejected ?? [],
      detail: delivery.detail ?? null,
      latestEventAt: delivery.latestEventAt ?? null,
      createdAt: new Date(),
      updatedAt: delivery.updatedAt ?? new Date(),
    };
    this.emailDeliveries.set(row.id, row);
    return row;
  }

  async updateEmailDelivery(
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
    const existing = this.emailDeliveries.get(id);
    if (!existing) return undefined;
    const updated: EmailDelivery = {
      ...existing,
      ...updates,
      updatedAt: updates.updatedAt ?? new Date(),
    };
    this.emailDeliveries.set(id, updated);
    return updated;
  }

  async getEmailDeliveryByProviderMessageId(providerMessageId: string): Promise<EmailDelivery | undefined> {
    return Array.from(this.emailDeliveries.values()).find((row) => row.providerMessageId === providerMessageId);
  }

  async createEmailDeliveryEvent(event: InsertEmailDeliveryEvent): Promise<EmailDeliveryEvent> {
    const row: EmailDeliveryEvent = {
      id: this.nextEmailDeliveryEventId++,
      deliveryId: event.deliveryId ?? null,
      provider: event.provider ?? "mailgun",
      providerEventId: event.providerEventId,
      providerMessageId: event.providerMessageId ?? null,
      eventType: event.eventType,
      recipient: event.recipient ?? null,
      severity: event.severity ?? null,
      payload: event.payload,
      occurredAt: event.occurredAt ?? null,
      createdAt: new Date(),
    };
    this.emailDeliveryEvents.push(row);
    return row;
  }

  async upsertMailProviderConnection(
    connection: InsertMailProviderConnection,
  ): Promise<MailProviderConnection> {
    const existing = Array.from(this.mailProviderConnections.values()).find(
      (row) =>
        row.provider === (connection.provider ?? "mailgun") &&
        row.mailboxAddress === (connection.mailboxAddress ?? null),
    );
    const row: MailProviderConnection = {
      id: existing?.id ?? this.nextMailProviderConnectionId++,
      userId: connection.userId ?? null,
      provider: connection.provider ?? "mailgun",
      displayName: connection.displayName,
      externalId: connection.externalId ?? null,
      mailboxAddress: connection.mailboxAddress ?? null,
      inboundWebhookPath: connection.inboundWebhookPath ?? null,
      status: connection.status ?? "active",
      visibilityScope: connection.visibilityScope ?? "global",
      config: connection.config ?? null,
      lastSyncedAt: connection.lastSyncedAt ?? null,
      lastError: connection.lastError ?? null,
      createdAt: existing?.createdAt ?? new Date(),
      updatedAt: connection.updatedAt ?? new Date(),
    };
    this.mailProviderConnections.set(row.id, row);
    return row;
  }

  async getMailProviderConnectionByProviderAndMailbox(
    provider: MailProviderConnection["provider"],
    mailboxAddress: string | null,
  ): Promise<MailProviderConnection | undefined> {
    return Array.from(this.mailProviderConnections.values()).find(
      (row) => row.provider === provider && row.mailboxAddress === mailboxAddress,
    );
  }

  async getMailProviderConnection(id: number): Promise<MailProviderConnection | undefined> {
    return this.mailProviderConnections.get(id);
  }

  async upsertMailbox(mailbox: InsertMailbox): Promise<Mailbox> {
    const existing = Array.from(this.mailboxes.values()).find(
      (row) => row.connectionId === mailbox.connectionId && row.address === mailbox.address,
    );
    const row: Mailbox = {
      id: existing?.id ?? this.nextMailboxId++,
      connectionId: mailbox.connectionId,
      userId: mailbox.userId ?? null,
      role: mailbox.role ?? "test_inbox",
      providerMailboxId: mailbox.providerMailboxId ?? null,
      address: mailbox.address,
      displayName: mailbox.displayName ?? null,
      visibilityScope: mailbox.visibilityScope ?? "global",
      isActive: mailbox.isActive ?? true,
      createdAt: existing?.createdAt ?? new Date(),
      updatedAt: mailbox.updatedAt ?? new Date(),
    };
    this.mailboxes.set(row.id, row);
    return row;
  }

  async getMailboxByAddress(connectionId: number, address: string): Promise<Mailbox | undefined> {
    return Array.from(this.mailboxes.values()).find(
      (row) => row.connectionId === connectionId && row.address === address,
    );
  }

  async getMailbox(id: number): Promise<Mailbox | undefined> {
    return this.mailboxes.get(id);
  }

  async upsertMailSyncCursor(cursor: InsertMailSyncCursor): Promise<MailSyncCursor> {
    const existing = Array.from(this.mailSyncCursors.values()).find(
      (row) => row.connectionId === cursor.connectionId && row.cursorType === cursor.cursorType,
    );
    const row: MailSyncCursor = {
      id: existing?.id ?? this.nextMailSyncCursorId++,
      connectionId: cursor.connectionId,
      mailboxId: cursor.mailboxId ?? null,
      cursorType: cursor.cursorType,
      cursorValue: cursor.cursorValue ?? null,
      syncStatus: cursor.syncStatus ?? "idle",
      lastSyncedAt: cursor.lastSyncedAt ?? null,
      lastError: cursor.lastError ?? null,
      createdAt: existing?.createdAt ?? new Date(),
      updatedAt: cursor.updatedAt ?? new Date(),
    };
    this.mailSyncCursors.set(row.id, row);
    return row;
  }

  async getMailSyncCursor(connectionId: number, cursorType: string): Promise<MailSyncCursor | undefined> {
    return Array.from(this.mailSyncCursors.values()).find(
      (row) => row.connectionId === connectionId && row.cursorType === cursorType,
    );
  }

  async upsertMailMessage(message: InsertMailMessage): Promise<MailMessage> {
    const existing =
      (message.sourceMessageUrl
        ? Array.from(this.mailMessages.values()).find((row) => row.sourceMessageUrl === message.sourceMessageUrl)
        : undefined) ??
      (message.providerEventId
        ? Array.from(this.mailMessages.values()).find((row) => row.providerEventId === message.providerEventId)
        : undefined);
    const row: MailMessage = {
      id: existing?.id ?? this.nextMailMessageId++,
      connectionId: message.connectionId,
      mailboxId: message.mailboxId,
      provider: message.provider ?? "mailgun",
      direction: message.direction ?? "inbound",
      providerEventId: message.providerEventId ?? null,
      providerMessageId: message.providerMessageId ?? null,
      sourceMessageUrl: message.sourceMessageUrl ?? null,
      subject: message.subject ?? null,
      sender: message.sender ?? null,
      fromHeader: message.fromHeader ?? null,
      recipient: message.recipient,
      headers: message.headers ?? null,
      bodyPlain: message.bodyPlain ?? null,
      bodyHtml: message.bodyHtml ?? null,
      strippedText: message.strippedText ?? null,
      rawBlobKey: message.rawBlobKey ?? null,
      normalizedBlobKey: message.normalizedBlobKey ?? null,
      metadata: message.metadata ?? null,
      receivedAt: message.receivedAt ?? null,
      createdAt: existing?.createdAt ?? new Date(),
      updatedAt: message.updatedAt ?? new Date(),
    };
    this.mailMessages.set(row.id, row);
    return row;
  }

  async getMailMessageBySourceUrl(sourceMessageUrl: string): Promise<MailMessage | undefined> {
    return Array.from(this.mailMessages.values()).find((row) => row.sourceMessageUrl === sourceMessageUrl);
  }

  async listMailMessages(mailboxId: number, limit = 50): Promise<MailMessage[]> {
    return Array.from(this.mailMessages.values())
      .filter((row) => row.mailboxId === mailboxId)
      .sort((a, b) => {
        const aTime = a.receivedAt ? new Date(a.receivedAt).getTime() : 0;
        const bTime = b.receivedAt ? new Date(b.receivedAt).getTime() : 0;
        return bTime - aTime || b.id - a.id;
      })
      .slice(0, limit);
  }

  async getMailMessage(id: number): Promise<MailMessage | undefined> {
    return this.mailMessages.get(id);
  }

  async replaceMailAttachments(messageId: number, attachments: InsertMailAttachment[]): Promise<MailAttachment[]> {
    for (const [id, attachment] of Array.from(this.mailAttachments.entries())) {
      if (attachment.messageId === messageId) this.mailAttachments.delete(id);
    }
    const rows = attachments.map((attachment) => {
      const row: MailAttachment = {
        id: this.nextMailAttachmentId++,
        messageId,
        fileName: attachment.fileName ?? null,
        contentType: attachment.contentType ?? null,
        sizeBytes: attachment.sizeBytes ?? null,
        contentId: attachment.contentId ?? null,
        blobKey: attachment.blobKey ?? null,
        metadata: attachment.metadata ?? null,
        createdAt: new Date(),
      };
      this.mailAttachments.set(row.id, row);
      return row;
    });
    return rows;
  }

  async listMailAttachments(messageId: number): Promise<MailAttachment[]> {
    return Array.from(this.mailAttachments.values())
      .filter((attachment) => attachment.messageId === messageId)
      .sort((a, b) => a.id - b.id);
  }

  async upsertEmailInboxMessage(message: InsertEmailInboxMessage): Promise<EmailInboxMessage> {
    const existing = Array.from(this.emailInboxMessages.values()).find((row) => row.messageUrl === message.messageUrl);
    const row: EmailInboxMessage = {
      id: existing?.id ?? this.nextEmailInboxMessageId++,
      provider: message.provider ?? "mailgun",
      recipient: message.recipient,
      sender: message.sender ?? null,
      fromHeader: message.fromHeader ?? null,
      subject: message.subject ?? null,
      bodyPlain: message.bodyPlain ?? null,
      bodyHtml: message.bodyHtml ?? null,
      strippedText: message.strippedText ?? null,
      providerMessageId: message.providerMessageId ?? null,
      storedEventId: message.storedEventId ?? null,
      messageUrl: message.messageUrl,
      headers: message.headers ?? null,
      attachments: message.attachments ?? null,
      receivedAt: message.receivedAt ?? null,
      createdAt: existing?.createdAt ?? new Date(),
    };
    this.emailInboxMessages.set(row.id, row);
    return row;
  }

  async listEmailInboxMessages(limit = 50): Promise<EmailInboxMessage[]> {
    return Array.from(this.emailInboxMessages.values())
      .sort((a, b) => {
        const aTime = a.receivedAt ? new Date(a.receivedAt).getTime() : 0;
        const bTime = b.receivedAt ? new Date(b.receivedAt).getTime() : 0;
        return bTime - aTime || b.id - a.id;
      })
      .slice(0, limit);
  }

  async getEmailInboxMessage(id: number): Promise<EmailInboxMessage | undefined> {
    return this.emailInboxMessages.get(id);
  }

  async createSessionLog(log: InsertSessionLog): Promise<SessionLog> {
    const newLog: SessionLog = {
      id: this.nextSessionLogId++,
      childId: log.childId,
      eventType: log.eventType,
      details: log.details,
      isCorrect: log.isCorrect ?? null,
      responseTimeMs: log.responseTimeMs ?? null,
      createdAt: new Date(),
    };

    this.sessionLogs.unshift(newLog);
    return newLog;
  }

  async getSessionLogs(
    childId: number,
    limitOrOptions?: number | { limit?: number; offset?: number; since?: Date; eventType?: string },
    offsetArg?: number,
  ): Promise<SessionLog[]> {
    const options =
      typeof limitOrOptions === "number"
        ? { limit: limitOrOptions, offset: offsetArg ?? 0 }
        : limitOrOptions;
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const sinceMs = options?.since ? options.since.getTime() : null;
    const eventType = options?.eventType?.trim() || null;
    const list = this.sessionLogs.filter((log) => {
      if (log.childId !== childId) return false;
      if (eventType && log.eventType !== eventType) return false;
      if (sinceMs != null) {
        const t = new Date(log.createdAt as Date).getTime();
        if (!Number.isFinite(t) || t < sinceMs) return false;
      }
      return true;
    });
    return list.slice(offset, offset + limit);
  }

  async countSessionLogsByDay(
    childId: number,
    options: { since: Date; eventType?: string },
  ): Promise<Array<{ day: string; count: number }>> {
    const sinceMs = options.since.getTime();
    const eventType = options.eventType?.trim() || null;
    const byDay = new Map<string, number>();
    for (const log of this.sessionLogs) {
      if (log.childId !== childId) continue;
      if (eventType && log.eventType !== eventType) continue;
      const t = new Date(log.createdAt as Date).getTime();
      if (!Number.isFinite(t) || t < sinceMs) continue;
      const d = new Date(t);
      const day = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
      byDay.set(day, (byDay.get(day) || 0) + 1);
    }
    return Array.from(byDay.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, count]) => ({ day, count }));
  }

  async createVoiceUsageEvent(event: InsertVoiceUsageEvent): Promise<VoiceUsageEvent> {
    const row: VoiceUsageEvent = {
      id: this.nextVoiceUsageEventId++,
      childId: event.childId,
      privacyClass: event.privacyClass ?? "behavioral",
      eventType: event.eventType,
      provider: event.provider ?? "unknown",
      uiActionId: event.uiActionId ?? null,
      latencyMs: event.latencyMs ?? null,
      failureCode: event.failureCode ?? null,
      createdAt: new Date(),
    };
    this.voiceUsageEvents.unshift(row);
    return row;
  }

  async listVoiceUsageEvents(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<VoiceUsageEvent[]> {
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const list = this.voiceUsageEvents.filter((event) => event.childId === childId);
    return list.slice(offset, offset + limit);
  }

  async getVoiceUsageSummary(childId: number, sampleEnrolled: boolean): Promise<VoiceUsageSummary> {
    const list = this.voiceUsageEvents.filter((event) => event.childId === childId);
    return summarizeVoiceUsageEvents(list, sampleEnrolled);
  }

  async createVoiceSystemEvent(event: InsertVoiceSystemEvent): Promise<VoiceSystemEvent> {
    const row: VoiceSystemEvent = {
      id: this.nextVoiceSystemEventId++,
      privacyClass: event.privacyClass ?? "system",
      component: event.component,
      eventType: event.eventType,
      provider: event.provider ?? "unknown",
      latencyMs: event.latencyMs ?? null,
      statusCode: event.statusCode ?? null,
      failureCode: event.failureCode ?? null,
      createdAt: new Date(),
    };
    this.voiceSystemEvents.unshift(row);
    return row;
  }

  async getVoiceSystemSummary(): Promise<VoiceSystemSummary> {
    return summarizeVoiceSystemEvents(this.voiceSystemEvents);
  }

  async createAdaptiveStateSnapshot(
    row: InsertAdaptiveStateSnapshotRow,
  ): Promise<AdaptiveStateSnapshotRow> {
    const created: AdaptiveStateSnapshotRow = {
      id: this.nextAdaptiveStateSnapshotId++,
      childId: row.childId,
      schemaVersion: row.schemaVersion,
      sequenceNumber: row.sequenceNumber,
      snapshot: row.snapshot,
      createdAt: new Date(),
    };
    this.adaptiveStateSnapshots.unshift(created.snapshot);
    return created;
  }

  async getLatestAdaptiveStateSnapshot(childId: number): Promise<AdaptiveStateSnapshot | undefined> {
    return this.adaptiveStateSnapshots.find((snapshot) => snapshot.childId === childId);
  }

  async listAdaptiveStateSnapshots(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<AdaptiveStateSnapshot[]> {
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const list = this.adaptiveStateSnapshots.filter((snapshot) => snapshot.childId === childId);
    return list.slice(offset, offset + limit);
  }

  async createAdaptiveAuditEvent(
    row: InsertAdaptiveAuditEventRow,
  ): Promise<AdaptiveAuditEventRow> {
    const created: AdaptiveAuditEventRow = {
      id: this.nextAdaptiveAuditEventId++,
      childId: row.childId,
      schemaVersion: row.schemaVersion,
      sequenceNumber: row.sequenceNumber,
      eventId: row.eventId,
      eventType: row.eventType,
      audit: row.audit,
      createdAt: new Date(),
    };
    this.adaptiveAuditEvents.unshift(created.audit);
    return created;
  }

  async listAdaptiveAuditEvents(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<AdaptiveAuditEntry[]> {
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const list = this.adaptiveAuditEvents.filter((audit) => audit.childId === childId);
    return list.slice(offset, offset + limit);
  }

  async getPrompts(): Promise<Prompt[]> {
    return [...this.prompts].sort((a, b) => a.id - b.id);
  }

  async createPrompt(prompt: InsertPrompt): Promise<Prompt> {
    const normalizedOptions = Array.from(
      prompt.options as ArrayLike<unknown>,
      (option) => String(option),
    );
    const newPrompt: Prompt = {
      id: this.nextPromptId++,
      skillCategory: prompt.skillCategory,
      promptText: prompt.promptText,
      options: normalizedOptions,
      expectedResponse: prompt.expectedResponse,
      complexityLevel: prompt.complexityLevel ?? 1,
      isActive: prompt.isActive ?? true,
    };

    this.prompts.push(newPrompt);
    return newPrompt;
  }

  async getLatestSkillAssessment(childId: number): Promise<SkillAssessment | undefined> {
    const list = this.skillAssessments
      .filter((a) => a.childId === childId)
      .sort(
        (a, b) =>
          new Date(b.completedAt ?? 0).getTime() - new Date(a.completedAt ?? 0).getTime(),
      );
    return list[0];
  }

  async updateLatestSkillAssessmentAiSummary(childId: number, aiSummary: string): Promise<SkillAssessment | undefined> {
    const list = this.skillAssessments
      .filter((a) => a.childId === childId)
      .sort(
        (a, b) =>
          new Date(b.completedAt ?? 0).getTime() - new Date(a.completedAt ?? 0).getTime(),
      );

    const latest = list[0];
    if (!latest) return undefined;

    latest.aiSummary = aiSummary;
    return latest;
  }

  async createSkillAssessment(assessment: InsertSkillAssessment): Promise<SkillAssessment> {
    const newAssessment: SkillAssessment = {
      id: this.nextSkillAssessmentId++,
      childId: assessment.childId,
      domainScores: assessment.domainScores as AssessmentDomainScores,
      supportLevel: assessment.supportLevel,
      recommendedComplexity: assessment.recommendedComplexity ?? 1,
      freeResponseData: assessment.freeResponseData ?? null,
      aiSummary: assessment.aiSummary ?? null,
      completedAt: new Date(),
    };
    this.skillAssessments.push(newAssessment);
    return newAssessment;
  }

  async listCarePlanItems(childId: number): Promise<CarePlanItem[]> {
    return this.carePlanItems
      .filter((i) => i.childId === childId)
      .sort((a, b) => new Date(a.reviewDate as any).getTime() - new Date(b.reviewDate as any).getTime());
  }

  async replaceCarePlanItems(childId: number, items: InsertCarePlanItem[]): Promise<CarePlanItem[]> {
    this.carePlanItems = this.carePlanItems.filter((i) => i.childId !== childId);

    const now = new Date();
    const inserted: CarePlanItem[] = items.map((item) => ({
      id: this.nextCarePlanItemId++,
      childId,
      goalText: item.goalText,
      reviewDate: item.reviewDate as any,
      notes: item.notes ?? null,
      status: item.status ?? "active",
      interventionId: null,
      sourcePatternId: null,
      sourceRuleId: null,
      appliedAt: null,
      source: "manual",
      createdAt: now,
      updatedAt: now,
    }));

    this.carePlanItems.push(...inserted);
    return inserted;
  }

  async appendCarePlanItems(childId: number, items: CarePlanPatchItem[]): Promise<CarePlanItem[]> {
    if (items.length === 0) return [];
    const now = new Date();
    const inserted: CarePlanItem[] = items.map((item) => ({
      id: this.nextCarePlanItemId++,
      childId,
      goalText: item.goalText,
      reviewDate: item.reviewDate as any,
      notes: null,
      status: item.status,
      interventionId: item.interventionId,
      sourcePatternId: item.sourcePatternId,
      sourceRuleId: item.sourceRuleId,
      appliedAt: now,
      source: item.source,
      createdAt: now,
      updatedAt: now,
    }));
    this.carePlanItems.push(...inserted);
    return inserted;
  }

  async applyCarePlanWithOutcomeSnapshot(
    childId: number,
    items: CarePlanPatchItem[],
    snapshot: InsertOutcomeSnapshot,
  ): Promise<CarePlanItem[]> {
    const inserted = await this.appendCarePlanItems(childId, items);
    try {
      await this.insertOutcomeSnapshot(childId, snapshot);
      return inserted;
    } catch (err) {
      const insertedIds = new Set(inserted.map((i) => i.id));
      this.carePlanItems = this.carePlanItems.filter((i) => !insertedIds.has(i.id));
      throw err;
    }
  }

  async recordInterventionCompletion(
    childId: number,
    completion: Omit<InsertInterventionCompletion, "childId">,
  ): Promise<InterventionCompletion> {
    const completedAt = completion.completedAt ?? new Date();
    const dup = this.interventionCompletionsList.find(
      (r) =>
        r.childId === childId &&
        r.interventionId === completion.interventionId &&
        new Date(r.completedAt as any).getTime() === completedAt.getTime(),
    );
    if (dup) return dup;

    const row: InterventionCompletion = {
      id: this.nextInterventionCompletionId++,
      childId,
      interventionId: completion.interventionId,
      completedAt,
      source: completion.source ?? "manual",
      carePlanItemId: completion.carePlanItemId ?? null,
      notes: completion.notes ?? null,
      createdAt: new Date(),
    };
    this.interventionCompletionsList.push(row);
    return row;
  }

  async getLastCompletionsByChild(childId: number): Promise<Record<string, Date>> {
    const result: Record<string, Date> = {};
    for (const r of this.interventionCompletionsList) {
      if (r.childId !== childId) continue;
      const d = new Date(r.completedAt as any);
      const prev = result[r.interventionId];
      if (!prev || d > prev) result[r.interventionId] = d;
    }
    return result;
  }

  async getCompletionsSince(childId: number, since: Date): Promise<InterventionCompletion[]> {
    return this.interventionCompletionsList.filter(
      (r) => r.childId === childId && new Date(r.completedAt as any) >= since,
    );
  }

  async insertOutcomeSnapshot(childId: number, snapshot: InsertOutcomeSnapshot): Promise<void> {
    this.outcomeSnapshotsList.push({
      id: this.nextOutcomeSnapshotId++,
      childId,
      snapshotAt: new Date(),
      windowDays: snapshot.windowDays,
      patternIds: snapshot.patternIds,
      severityCounts: snapshot.severityCounts,
      abcEventCount: snapshot.abcEventCount,
      recommendationIds: snapshot.recommendationIds,
      adherence7d: snapshot.adherence7d ?? null,
      createdAt: new Date(),
    });
  }

  async listOutcomeSnapshots(childId: number, limit = 50): Promise<OutcomeSnapshot[]> {
    return this.outcomeSnapshotsList
      .filter((s) => s.childId === childId)
      .sort((a, b) => b.snapshotAt.getTime() - a.snapshotAt.getTime())
      .slice(0, limit)
      .map((s) => ({
        id: s.id,
        childId: s.childId,
        snapshotAt: s.snapshotAt,
        windowDays: s.windowDays,
        patternIds: s.patternIds,
        severityCounts: s.severityCounts,
        abcEventCount: s.abcEventCount,
        recommendationIds: s.recommendationIds,
        adherence7d: s.adherence7d,
        createdAt: s.createdAt,
      }));
  }

  async ingestTabletEvents(childId: number, events: InsertTabletEvent[]): Promise<{ accepted: number; deduped: number }> {
    let accepted = 0;
    let deduped = 0;
    for (const e of events) {
      if (this.tabletEvents.some((row) => row.clientEventId === e.clientEventId)) {
        deduped += 1;
        continue;
      }
      const snapshot = {
        tablet: [...this.tabletEvents],
        outbox: [...this.outboxEventsList],
        nextTablet: this.nextTabletEventId,
        nextOutbox: this.nextOutboxEventId,
      };
      try {
        const row: TabletEvent = {
          id: this.nextTabletEventId++,
          childId,
          clientEventId: e.clientEventId,
          eventType: e.eventType as any,
          payload: e.payload as any,
          occurredAt: e.occurredAt as any,
          receivedAt: new Date(),
        };
        this.tabletEvents.unshift(row);
        if (row.eventType === "communication_tap") {
          const { insert } = buildCommunicationTapOutbox(row);
          this.outboxEventsList.push(this.toOutboxRow(insert));
        }
        accepted += 1;
      } catch (err) {
        this.tabletEvents = snapshot.tablet;
        this.outboxEventsList = snapshot.outbox;
        this.nextTabletEventId = snapshot.nextTablet;
        this.nextOutboxEventId = snapshot.nextOutbox;
        throw err;
      }
    }
    return { accepted, deduped };
  }

  async listTabletEvents(
    childId: number,
    options?: { limit?: number; offset?: number; eventType?: TabletEvent["eventType"] },
  ): Promise<TabletEvent[]> {
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const eventType = options?.eventType ?? null;
    const list = this.tabletEvents.filter((row) => row.childId === childId && (!eventType || row.eventType === eventType));
    return list.slice(offset, offset + limit);
  }

  async createBehaviorEvent(event: InsertBehaviorEvent): Promise<BehaviorEvent> {
    const snapshot = {
      behavior: [...this.behaviorEvents],
      outbox: [...this.outboxEventsList],
      nextBehavior: this.nextBehaviorEventId,
      nextOutbox: this.nextOutboxEventId,
    };
    try {
      const row: BehaviorEvent = {
        id: this.nextBehaviorEventId++,
        childId: event.childId,
        antecedent: event.antecedent,
        behavior: event.behavior,
        consequence: event.consequence,
        severity: (event.severity as any) ?? "medium",
        contextTags: normalizeTagsForStorage((event.contextTags as string[]) ?? []),
        notes: (event.notes as any) ?? null,
        durationMs: (event as any).durationMs ?? null,
        endedAt: (event as any).endedAt ?? null,
        settingFamiliarity: (event as any).settingFamiliarity ?? "known",
        personFamiliarity: (event as any).personFamiliarity ?? "known",
        analysisPeriod: (event as any).analysisPeriod ?? "intervention",
        occurredAt: event.occurredAt as any,
        createdAt: new Date(),
      };
      this.behaviorEvents.unshift(row);
      const { insert } = buildBehaviorCreatedOutbox(row);
      this.outboxEventsList.push(this.toOutboxRow(insert));
      return row;
    } catch (err) {
      this.behaviorEvents = snapshot.behavior;
      this.outboxEventsList = snapshot.outbox;
      this.nextBehaviorEventId = snapshot.nextBehavior;
      this.nextOutboxEventId = snapshot.nextOutbox;
      throw err;
    }
  }

  async listBehaviorEvents(
    childId: number,
    options?: { limit?: number; offset?: number; severity?: BehaviorEvent["severity"] },
  ): Promise<BehaviorEvent[]> {
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const severity = options?.severity ?? null;
    const list = this.behaviorEvents.filter(
      (row) => row.childId === childId && (!severity || row.severity === severity),
    );
    return list.slice(offset, offset + limit);
  }

  async createTherapistInvite(row: Parameters<IStorage["createTherapistInvite"]>[0]): Promise<TherapistInvite> {
    const invite: TherapistInvite = {
      id: this.nextTherapistInviteId++,
      token: row.token,
      tokenHash: row.tokenHash,
      caregiverId: row.caregiverId,
      childId: row.childId,
      inviteeEmail: row.inviteeEmail.toLowerCase(),
      therapistId: null,
      status: "pending",
      createdAt: new Date(),
      expiresAt: row.expiresAt,
      acceptedAt: null,
      revokedAt: null,
      revokedBy: null,
    };
    this.therapistInvitesList.push(invite);
    return invite;
  }

  async getTherapistInviteByTokenHash(tokenHash: string) {
    return this.therapistInvitesList.find((i) => i.tokenHash === tokenHash);
  }

  async getTherapistInviteById(id: number) {
    return this.therapistInvitesList.find((i) => i.id === id);
  }

  async listTherapistInvites(caregiverId: number, childId?: number) {
    return this.therapistInvitesList
      .filter((i) => i.caregiverId === caregiverId && (childId == null || i.childId === childId))
      .sort((a, b) => new Date(b.createdAt as Date).getTime() - new Date(a.createdAt as Date).getTime());
  }

  async updateTherapistInvite(id: number, updates: Partial<TherapistInvite>) {
    const idx = this.therapistInvitesList.findIndex((i) => i.id === id);
    if (idx < 0) return undefined;
    this.therapistInvitesList[idx] = { ...this.therapistInvitesList[idx], ...updates };
    return this.therapistInvitesList[idx];
  }

  async createTherapistChildLink(row: Parameters<IStorage["createTherapistChildLink"]>[0]) {
    const link: TherapistChildLink = {
      id: this.nextTherapistChildLinkId++,
      therapistId: row.therapistId,
      childId: row.childId,
      caregiverId: row.caregiverId,
      inviteId: row.inviteId,
      status: "active",
      grantedAt: new Date(),
      revokedAt: null,
      revokedBy: null,
      expiresAt: row.expiresAt ?? null,
    };
    this.therapistChildLinksList.push(link);
    return link;
  }

  async getTherapistChildLink(therapistId: number, childId: number) {
    return this.therapistChildLinksList.find((l) => l.therapistId === therapistId && l.childId === childId);
  }

  async revokeTherapistLink(linkId: number, revokedBy: number) {
    const link = this.therapistChildLinksList.find((l) => l.id === linkId);
    if (link) {
      link.status = "revoked";
      link.revokedAt = new Date();
      link.revokedBy = revokedBy;
    }
  }

  async listTherapistChildLinksForTherapist(therapistId: number) {
    return this.therapistChildLinksList.filter((l) => l.therapistId === therapistId);
  }

  async getLinkedTherapistsForChild(childId: number) {
    const links = this.therapistChildLinksList.filter(
      (l) => l.childId === childId && l.status === "active",
    );
    return links
      .map((l) => this.users.get(l.therapistId))
      .filter((u): u is User => u != null);
  }

  async getActiveChildIdsForCrisisSweep(days: number) {
    const since = Date.now() - days * 86_400_000;
    const ids = new Set<number>();
    for (const s of this.outcomeSnapshotsList) {
      if (new Date(s.snapshotAt).getTime() >= since) ids.add(s.childId);
    }
    for (const e of this.behaviorEvents) {
      if (new Date(e.occurredAt as Date).getTime() >= since) ids.add(e.childId);
    }
    for (const e of this.tabletEvents) {
      if (new Date(e.occurredAt as Date).getTime() >= since) ids.add(e.childId);
    }
    return Array.from(ids);
  }

  async listCrisisSignalSnapshots(childId: number, limit: number): Promise<CrisisSignalSnapshot[]> {
    return this.crisisSignalSnapshotsList
      .filter((s) => s.childId === childId)
      .sort((a, b) => new Date(b.capturedAt as Date).getTime() - new Date(a.capturedAt as Date).getTime())
      .slice(0, limit);
  }

  async insertCrisisSignalSnapshot(snapshot: InsertCrisisSignalSnapshot): Promise<CrisisSignalSnapshot> {
    const row: CrisisSignalSnapshot = {
      id: this.nextCrisisSignalSnapshotId++,
      childId: snapshot.childId,
      capturedAt: new Date(),
      source: snapshot.source,
      windowDays: snapshot.windowDays,
      patternIds: snapshot.patternIds,
      actionPatternIds: snapshot.actionPatternIds,
      recommendationIds: snapshot.recommendationIds,
      abcEventCount: snapshot.abcEventCount,
      tabletSummary: snapshot.tabletSummary,
    };
    this.crisisSignalSnapshotsList.push(row);
    return row;
  }

  async insertCrisisEvent(event: InsertCrisisEvent): Promise<CrisisEvent> {
    const snapshot = {
      crisis: [...this.crisisEventsList],
      outbox: [...this.outboxEventsList],
      nextCrisis: this.nextCrisisEventId,
      nextOutbox: this.nextOutboxEventId,
    };
    try {
      const row: CrisisEvent = {
        id: this.nextCrisisEventId++,
        childId: event.childId,
        triggerType: event.triggerType,
        severity: event.severity,
        status: "open",
        triggerPayload: event.triggerPayload,
        firedAt: new Date(),
        acknowledgedAt: null,
        acknowledgedBy: null,
        escalatedAt: null,
        escalatedBy: null,
        resolvedAt: null,
        resolvedBy: null,
        resolutionNote: null,
      };
      this.crisisEventsList.push(row);
      const { insert } = buildCrisisFiredOutbox(row);
      this.outboxEventsList.push(this.toOutboxRow(insert));
      return row;
    } catch (err) {
      this.crisisEventsList = snapshot.crisis;
      this.outboxEventsList = snapshot.outbox;
      this.nextCrisisEventId = snapshot.nextCrisis;
      this.nextOutboxEventId = snapshot.nextOutbox;
      throw err;
    }
  }

  async getOpenCrisisEvent(childId: number, triggerType: CrisisTriggerType) {
    return this.crisisEventsList.find(
      (e) =>
        e.childId === childId &&
        e.triggerType === triggerType &&
        (e.status === "open" || e.status === "acknowledged" || e.status === "escalated"),
    );
  }

  async getCrisisEvent(id: number) {
    return this.crisisEventsList.find((e) => e.id === id);
  }

  async listCrisisEventsForChild(childId: number) {
    return this.crisisEventsList
      .filter((e) => e.childId === childId)
      .sort((a, b) => new Date(b.firedAt as Date).getTime() - new Date(a.firedAt as Date).getTime());
  }

  async updateCrisisEventStatus(id: number, fields: Parameters<IStorage["updateCrisisEventStatus"]>[1]) {
    const idx = this.crisisEventsList.findIndex((e) => e.id === id);
    if (idx < 0) throw new Error("Crisis event not found");
    this.crisisEventsList[idx] = {
      ...this.crisisEventsList[idx],
      ...fields,
      triggerPayload: fields.triggerPayload ?? this.crisisEventsList[idx].triggerPayload,
    };
    return this.crisisEventsList[idx];
  }

  async insertCrisisAlertDelivery(row: Parameters<IStorage["insertCrisisAlertDelivery"]>[0]) {
    this.crisisAlertDeliveriesList.push({
      id: this.nextCrisisAlertDeliveryId++,
      crisisEventId: row.crisisEventId,
      recipientId: row.recipientId,
      channel: row.channel,
      status: row.status,
      deliveredAt: row.deliveredAt ?? null,
      failureReason: row.failureReason ?? null,
      attemptCount: row.attemptCount ?? 0,
      lastAttemptAt: row.lastAttemptAt ?? null,
      createdAt: new Date(),
    });
  }

  async updateCrisisAlertDelivery(
    crisisEventId: number,
    recipientId: number,
    channel: "in_app" | "email",
    status: "pending" | "delivered" | "failed" | "failed_permanent",
    failureReason?: string,
    attemptCount?: number,
    lastAttemptAt?: Date | null,
  ) {
    const row = this.crisisAlertDeliveriesList.find(
      (d) =>
        d.crisisEventId === crisisEventId &&
        d.recipientId === recipientId &&
        d.channel === channel,
    );
    if (row) {
      row.status = status;
      row.failureReason = failureReason ?? null;
      row.deliveredAt = status === "delivered" ? new Date() : row.deliveredAt;
      if (attemptCount != null) row.attemptCount = attemptCount;
      if (lastAttemptAt !== undefined) row.lastAttemptAt = lastAttemptAt;
    }
  }

  async listFailedCrisisEmailDeliveries() {
    return this.crisisAlertDeliveriesList.filter(
      (d) => d.channel === "email" && d.status === "failed",
    );
  }

  async listCrisisAlertDeliveriesForRecipient(crisisEventId: number, recipientId: number) {
    return this.crisisAlertDeliveriesList
      .filter((d) => d.crisisEventId === crisisEventId && d.recipientId === recipientId)
      .map((d) => ({
        channel: d.channel as "in_app" | "email",
        status: d.status as "pending" | "delivered" | "failed" | "failed_permanent",
      }));
  }

  async getCrisisSuppressionRules(childId: number) {
    return this.crisisSuppressionRulesList.filter((r) => r.childId === childId);
  }

  async upsertCrisisSuppressionRule(row: Parameters<IStorage["upsertCrisisSuppressionRule"]>[0]) {
    const existing = this.crisisSuppressionRulesList.find(
      (r) => r.childId === row.childId && r.triggerType === row.triggerType,
    );
    if (existing) {
      existing.suppressedUntil = row.suppressedUntil;
      existing.createdByEvent = row.createdByEvent ?? null;
      return;
    }
    this.crisisSuppressionRulesList.push({
      id: this.nextCrisisSuppressionRuleId++,
      childId: row.childId,
      triggerType: row.triggerType,
      suppressedUntil: row.suppressedUntil,
      createdByEvent: row.createdByEvent ?? null,
      createdAt: new Date(),
    });
  }

  async getLearnerProfile(childId: number): Promise<LearnerProfileRow | undefined> {
    return this.learnerProfilesMap.get(childId);
  }

  async upsertLearnerProfile(
    childId: number,
    profile: Omit<InsertLearnerProfile, "childId">,
  ): Promise<LearnerProfileRow> {
    const row: LearnerProfileRow = {
      childId,
      reinforcerCategories: profile.reinforcerCategories ?? [],
      regulationStrategies: profile.regulationStrategies ?? [],
      knownDifficultyContexts: profile.knownDifficultyContexts ?? [],
      availableSettings: profile.availableSettings ?? [],
      highAversionTriggers: profile.highAversionTriggers ?? [],
      updatedAt: new Date(),
    };
    this.learnerProfilesMap.set(childId, row);
    return row;
  }

  async listSkillTargets(childId: number): Promise<SkillTargetRow[]> {
    return this.skillTargetsList.filter((t) => t.childId === childId && !t.archivedAt);
  }

  async listSkillSessionLogs(childId: number, options?: { limit?: number }): Promise<SkillSessionLogRow[]> {
    const limit = Math.max(1, Math.min(200, options?.limit ?? 200));
    return this.skillSessionLogsList.filter((s) => s.childId === childId).slice(0, limit);
  }

  private toOutboxRow(insert: InsertOutboxEvent): OutboxEvent {
    if (this.outboxEventsList.some((r) => r.eventId === insert.eventId)) {
      throw new Error(`duplicate outbox event_id: ${insert.eventId}`);
    }
    const row: OutboxEvent = {
      id: this.nextOutboxEventId++,
      eventId: insert.eventId,
      aggregateType: insert.aggregateType,
      aggregateId: insert.aggregateId,
      eventType: insert.eventType,
      payload: insert.payload,
      createdAt: new Date(),
      publishedAt: insert.publishedAt ?? null,
      claimedAt: insert.claimedAt ?? null,
      attemptCount: insert.attemptCount ?? 0,
      lastError: insert.lastError ?? null,
    };
    return row;
  }

  async insertOutboxEvent(row: InsertOutboxEvent): Promise<OutboxEvent> {
    const created = this.toOutboxRow(row);
    this.outboxEventsList.push(created);
    return created;
  }

  async claimUnpublishedOutboxEvents(opts: {
    limit: number;
    maxAttempts: number;
  }): Promise<OutboxEvent[]> {
    const leaseMs = outboxClaimLeaseMs();
    const now = Date.now();
    const candidates = this.outboxEventsList
      .filter((r) => {
        if (r.publishedAt != null) return false;
        if (r.attemptCount >= opts.maxAttempts) return false;
        if (this.outboxLockedIds.has(r.id)) return false;
        if (r.claimedAt != null && now - new Date(r.claimedAt).getTime() < leaseMs) return false;
        return true;
      })
      .sort((a, b) => a.id - b.id)
      .slice(0, opts.limit);
    const claimedAt = new Date();
    for (const r of candidates) {
      this.outboxLockedIds.add(r.id);
      r.claimedAt = claimedAt;
    }
    return candidates.map((r) => ({ ...r }));
  }

  async markOutboxPublished(ids: number[], publishedAt: Date): Promise<void> {
    for (const id of ids) {
      const row = this.outboxEventsList.find((r) => r.id === id);
      if (row) {
        row.publishedAt = publishedAt;
        row.claimedAt = null;
      }
      this.outboxLockedIds.delete(id);
    }
  }

  async recordOutboxPublishFailure(id: number, error: string): Promise<void> {
    const row = this.outboxEventsList.find((r) => r.id === id);
    if (row) {
      row.attemptCount += 1;
      row.lastError = error.slice(0, 2000);
      row.claimedAt = null;
    }
    this.outboxLockedIds.delete(id);
  }

  async processUnpublishedOutboxBatch(
    opts: { limit: number; maxAttempts: number },
    handler: (row: OutboxEvent) => Promise<"published" | "failed">,
  ): Promise<{ published: number; failed: number }> {
    const rows = await this.claimUnpublishedOutboxEvents(opts);
    let published = 0;
    let failed = 0;
    const now = new Date();

    for (const row of rows) {
      try {
        const result = await handler(row);
        if (result === "published") {
          await this.markOutboxPublished([row.id], now);
          published += 1;
        } else {
          await this.recordOutboxPublishFailure(row.id, "handler returned failed");
          failed += 1;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await this.recordOutboxPublishFailure(row.id, message);
        failed += 1;
      }
    }

    return { published, failed };
  }
}

export function createStorage(): IStorage {
  if (process.env.NODE_ENV === "test") return new MemoryStorage();
  return isDatabaseConfigured ? new DatabaseStorage() : new MemoryStorage();
}

export let storage: IStorage = createStorage();

export function resetStorageForTests() {
  if (process.env.NODE_ENV !== "test") return;
  storage = new MemoryStorage();
}