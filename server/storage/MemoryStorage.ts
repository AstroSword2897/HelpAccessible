import type {
  InsertChildProfile,
  InsertSessionLog,
  InsertAdaptiveAuditEventRow,
  InsertAdaptiveStateSnapshotRow,
  InsertVoiceSystemEvent,
  InsertVoiceUsageEvent,
  InsertEmailDelivery,
  InsertEmailDeliveryEvent,
  InsertEmailInboxMessage,
  InsertMailAttachment,
  InsertMailMessage,
  InsertMailProviderConnection,
  InsertMailSyncCursor,
  InsertMailbox,
  InsertPrompt,
  InsertSkillAssessment,
  InsertUser,
  InsertSession,
  ChildProfile,
  SessionLog,
  VoiceSystemEvent,
  VoiceUsageEvent,
  VoiceUsageSummary,
  VoiceSystemSummary,
  EmailDelivery,
  EmailDeliveryEvent,
  EmailInboxMessage,
  MailAttachment,
  MailMessage,
  MailProviderConnection,
  MailSyncCursor,
  Mailbox,
  Prompt,
  SkillAssessment,
  CarePlanItem,
  InsertCarePlanItem,
  InterventionCompletion,
  InsertInterventionCompletion,
  InsertOutcomeSnapshot,
  OutcomeSnapshot,
  TabletEvent,
  InsertTabletEvent,
  BehaviorEvent,
  InsertBehaviorEvent,
  InsertCrisisEvent,
  InsertCrisisSignalSnapshot,
  CrisisEvent,
  CrisisSignalSnapshot,
  CrisisTriggerType,
  CrisisSuppressionRule,
  TherapistInvite,
  TherapistChildLink,
  User,
  Session,
  UpdateChildProfileRequest,
  OutboxEvent,
  InsertOutboxEvent,
  LearnerProfileRow,
  InsertLearnerProfile,
  SkillTargetRow,
  SkillSessionLogRow,
  AdaptiveAuditEventRow,
  AdaptiveStateSnapshotRow,
  AdaptiveEventRow,
  AdaptiveStateCurrentRow,
  CommunicationMessageRow,
  FunctionalSupportPlanRow,
  FunctionalSupportEventRow,
  PartnerResponseEventRow,
  RepairEventRow,
} from "@shared/schema";
import type { CarePlanPatchItem } from "@shared/behavior/carePlanPatch";
import type { AdaptiveAuditEntry, AdaptiveStateSnapshot } from "@shared/adaptive/snapshots";
import type {
  AccountDeletionOptions,
  AccountDeletionPlan,
  AccountDeletionRecord,
  BehaviorEventListOptions,
  IStorage,
  PendingObjectDeletion,
  PendingVoiceDeletion,
  VoiceEmbeddingItem,
} from "./types";
import * as children from "./memory/children";
import * as auth from "./memory/auth";
import * as accountDeletionMem from "./memory/accountDeletion";
import * as mail from "./memory/mail";
import * as sessionLogs from "./memory/sessionLogs";
import * as voice from "./memory/voice";
import * as pronunciation from "./memory/pronunciation";
import * as voiceEnrollments from "./memory/voiceEnrollments";
import type {
  PronunciationOverride,
  PronunciationOverrideWrite,
  PronunciationSeed,
} from "@shared/pronunciation/types";
import * as adaptive from "./memory/adaptive";
import * as assessmentDomain from "./memory/assessment";
import * as behavior from "./memory/behavior";
import * as ruleEffectiveness from "./memory/ruleEffectiveness";
import * as evidenceFeedbackMem from "./memory/evidenceFeedback";
import * as outcomeReportsMem from "./memory/outcomeReports";
import * as therapistReviewsMem from "./memory/therapistReviews";
import * as tileIconsMem from "./memory/tileIcons";
import * as outbox from "./memory/outbox";
import * as instructionalSafety from "./memory/instructionalSafety";
import * as playComm from "./memory/playComm";
import * as synthetics from "./memory/synthetics";
import * as lapStars from "./memory/lapStars";
import * as lapThemePreferenceMem from "./memory/lapThemePreference";
import * as parentalControlsMem from "./memory/parentalControls";
import * as playtimeSessionsMem from "./memory/playtimeSessions";
import * as childModeLocksMem from "./memory/childModeLocks";
import * as playtimeSettingsMem from "./memory/playtimeSettings";
import * as playtimeWorldActivityLedgerMem from "./memory/playtimeWorldActivityLedger";
import * as playtimeWorldProgressMem from "./memory/playtimeWorldProgress";

export class MemoryStorage implements IStorage {
  childProfiles = new Map<number, ChildProfile>();
  /** S3-3: object keys awaiting deletion after an account deletion, keyed by object key. */
  pendingObjectDeletions = new Map<string, PendingObjectDeletion>();
  /** S3-4 tombstones, by account id. Fields are not named like a row's owner, so a later deletion keeps them. */
  accountDeletions = new Map<number, AccountDeletionRecord>();
  /** S3-4 voice embeddings still to delete, by `kind:itemId`. */
  pendingVoiceDeletions = new Map<string, PendingVoiceDeletion>();
  sessionLogs: SessionLog[] = [];
  adaptiveStateSnapshots: AdaptiveStateSnapshot[] = [];
  adaptiveAuditEvents: AdaptiveAuditEntry[] = [];
  adaptiveEvents: AdaptiveEventRow[] = [];
  adaptiveStateCurrent: Map<number, AdaptiveStateCurrentRow> = new Map();
  voiceUsageEvents: VoiceUsageEvent[] = [];
  voiceSystemEvents: VoiceSystemEvent[] = [];
  pronunciationOverrides: PronunciationOverride[] = [];
  /** Server-only voice enrollment ids by child (VERIFY-2). */
  voiceEnrollmentIds: Map<number, string> = new Map();
  emailDeliveries = new Map<number, EmailDelivery>();
  emailDeliveryEvents: EmailDeliveryEvent[] = [];
  mailProviderConnections = new Map<number, MailProviderConnection>();
  mailboxes = new Map<number, Mailbox>();
  mailSyncCursors = new Map<number, MailSyncCursor>();
  mailMessages = new Map<number, MailMessage>();
  mailAttachments = new Map<number, MailAttachment>();
  emailInboxMessages = new Map<number, EmailInboxMessage>();
  prompts: Prompt[] = [];
  users = new Map<number, User>();
  syntheticAccounts = new Map<number, import("@shared/schema").SyntheticAccountRow>();
  nextSyntheticAccountId = 1;
  sessions = new Map<string, Session & { user: User }>();
  nextChildProfileId = 1;
  nextSessionLogId = 1;
  nextAdaptiveStateSnapshotId = 1;
  nextAdaptiveAuditEventId = 1;
  nextAdaptiveEventId = 1;
  nextVoiceUsageEventId = 1;
  nextPronunciationOverrideId = 1;
  nextVoiceSystemEventId = 1;
  nextEmailDeliveryId = 1;
  nextEmailDeliveryEventId = 1;
  nextMailProviderConnectionId = 1;
  nextMailboxId = 1;
  nextMailSyncCursorId = 1;
  nextMailMessageId = 1;
  nextMailAttachmentId = 1;
  nextEmailInboxMessageId = 1;
  nextPromptId = 1;
  nextUserId = 1;
  nextSessionId = 1;
  skillAssessments: SkillAssessment[] = [];
  nextSkillAssessmentId = 1;
  carePlanItems: CarePlanItem[] = [];
  nextCarePlanItemId = 1;
  applyIdempotencyKeys = new Map<string, Date>();
  carePlanReplaceAuditList: Array<{
    id: number;
    childId: number;
    actorUserId: number;
    replacedAt: Date;
    priorItemCount: number;
    newItemCount: number;
    priorItemsJson: unknown[];
    newItemsJson: unknown[];
  }> = [];
  nextCarePlanReplaceAuditId = 1;
  lapStarLedger: import("@shared/schema").LapStarLedgerRow[] = [];
  nextLapStarLedgerId = 1;
  parentalControls: import("@shared/schema").ParentalControlsRow[] = [];
  nextParentalControlsId = 1;
  playtimeSessions: import("@shared/schema").PlaytimeSessionRow[] = [];
  nextPlaytimeSessionId = 1;
  childModeLocks: import("@shared/schema").ChildModeLockRow[] = [];
  nextChildModeLockId = 1;
  playtimeSettings: import("@shared/schema").PlaytimeSettingsRow[] = [];
  nextPlaytimeSettingsId = 1;
  playtimeWorldActivityLedger: import("@shared/schema").PlaytimeWorldActivityLedgerRow[] = [];
  nextPlaytimeWorldActivityLedgerId = 1;
  playtimeWorldVisits: import("@shared/schema").PlaytimeWorldVisitRow[] = [];
  playtimeWorldProgress: import("@shared/schema").PlaytimeWorldProgressRow[] = [];
  nextPlaytimeWorldProgressId = 1;
  playtimeWorldCustomizations: import("@shared/schema").PlaytimeWorldCustomizationRow[] = [];
  playtimeWorldResetAudits: import("@shared/schema").PlaytimeWorldResetAuditRow[] = [];
  nextPlaytimeWorldResetAuditId = 1;
  childScreenTimeUsage: import("@shared/schema").ChildScreenTimeUsageRow[] = [];
  nextChildScreenTimeUsageId = 1;
  lapThemePreferences: import("@shared/schema").LapThemePreferenceRow[] = [];
  lapThemePrefAudits: import("@shared/schema").LapThemePrefAuditRow[] = [];
  nextLapThemePrefAuditId = 1;
  interventionCompletionsList: InterventionCompletion[] = [];
  nextInterventionCompletionId = 1;
  outcomeSnapshotsList: Array<{
    id: number;
    childId: number;
    snapshotAt: Date;
    windowDays: number;
    patternIds: string[];
    severityCounts: { low: number; medium: number; high: number };
    abcEventCount: number;
    recommendationIds: string[];
    recommendationLineage: import("@shared/behavior/feedbackContract").RecommendationLineage;
    adherence7d: number | null;
    rulesetVersion: string | null;
    createdAt: Date;
  }> = [];
  nextOutcomeSnapshotId = 1;
  ruleEffectivenessWeeklyList: Array<
    Omit<import("@shared/schema").RuleEffectivenessWeeklyRow, "id">
  > = [];
  ruleEffectivenessFlagsList: import("@shared/schema").RuleEffectivenessFlagRow[] = [];
  nextRuleEffectivenessFlagId = 1;
  evidenceFeedbackList: Array<import("./types").NewEvidenceFeedback & { createdAt: Date }> = [];
  evidenceWeightsList: Array<import("@shared/rag/evidenceWeights").EvidenceWeight & { version: number }> = [];
  caregiverOutcomeReportsList: import("@shared/schema").CaregiverOutcomeReportRow[] = [];
  nextCaregiverOutcomeReportId = 1;
  therapistReviewsList: import("@shared/schema").TherapistReviewRow[] = [];
  nextTherapistReviewId = 1;
  tileIconsList: import("@shared/schema").ChildTileIconRow[] = [];
  nextTileIconId = 1;
  therapistInvitesList: TherapistInvite[] = [];
  nextTherapistInviteId = 1;
  therapistChildLinksList: TherapistChildLink[] = [];
  nextTherapistChildLinkId = 1;
  crisisEventsList: CrisisEvent[] = [];
  nextCrisisEventId = 1;
  crisisAlertDeliveriesList: Array<{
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
  nextCrisisAlertDeliveryId = 1;
  crisisSuppressionRulesList: CrisisSuppressionRule[] = [];
  crisisSignalSnapshotsList: CrisisSignalSnapshot[] = [];
  nextCrisisSignalSnapshotId = 1;
  learnerProfilesMap = new Map<number, LearnerProfileRow>();
  skillTargetsList: SkillTargetRow[] = [];
  skillSessionLogsList: SkillSessionLogRow[] = [];
  nextSkillTargetId = 1;
  nextSkillSessionLogId = 1;
  nextCrisisSuppressionRuleId = 1;
  tabletEvents: TabletEvent[] = [];
  nextTabletEventId = 1;
  behaviorEvents: BehaviorEvent[] = [];
  nextBehaviorEventId = 1;
  outboxEventsList: OutboxEvent[] = [];
  nextOutboxEventId = 1;
  instructionalDecisions: Array<{
    id: number;
    childId: number;
    decision: import("@shared/instructional-safety").InstructionalSafetyDecision;
    createdAt: Date;
  }> = [];
  nextInstructionalDecisionId = 1;
  instructionalReviewQueue: import("@shared/instructional-safety").InstructionalReviewQueueRow[] = [];
  nextInstructionalReviewQueueId = 1;
  playCommMessages: CommunicationMessageRow[] = [];
  functionalSupportPlans: FunctionalSupportPlanRow[] = [];
  functionalSupportEvents: FunctionalSupportEventRow[] = [];
  nextFunctionalSupportEventId = 1;
  partnerResponseEvents: PartnerResponseEventRow[] = [];
  nextPartnerResponseEventId = 1;
  repairEvents: RepairEventRow[] = [];
  nextRepairEventId = 1;
  outboxLockedIds = new Set<number>();
  /** tokenHash -> { id, userId, expiresAt } */
  passwordResets = new Map<
    string,
    { id: number; userId: number; expiresAt: Date }
  >();
  nextPasswordResetId = 1;
  /** userId -> latest OTP row */
  passwordResetOtpsByUser = new Map<
    number,
    { id: number; otpHash: string; expiresAt: Date; attempts: number }
  >();
  nextPasswordResetOtpId = 1;

  /** Used by domain modules + tests that patch the prototype for rollback simulation. */
  toOutboxRow(insert: InsertOutboxEvent): OutboxEvent {
    return outbox.toOutboxRow(this, insert);
  }

  async getChildProfile(id: number): Promise<ChildProfile | undefined> {
    return children.getChildProfile(this, id);
  }

  async updateChildProfile(
    id: number,
    updates: UpdateChildProfileRequest,
  ): Promise<ChildProfile | undefined> {
    return children.updateChildProfile(this, id, updates);
  }

  async createChildProfile(profile: InsertChildProfile): Promise<ChildProfile> {
    return children.createChildProfile(this, profile);
  }

  async getChildProfilesByUserId(userId: number): Promise<ChildProfile[]> {
    return children.getChildProfilesByUserId(this, userId);
  }

  async createUser(user: InsertUser): Promise<User> {
    return auth.createUser(this, user);
  }

  async createUserWithChildAndSession(args: {
    user: InsertUser;
    childProfile: Omit<InsertChildProfile, "userId">;
    session: InsertSession;
  }): Promise<{ user: User; childProfile: ChildProfile; session: Session }> {
    return auth.createUserWithChildAndSession(this, args);
  }

  async updateUser(
    id: number,
    updates: { name?: string; passwordHash?: string; displayTitle?: string | null; organization?: string | null },
  ): Promise<User | undefined> {
    return auth.updateUser(this, id, updates);
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    return auth.getUserByEmail(this, email);
  }

  async getUserById(id: number): Promise<User | undefined> {
    return auth.getUserById(this, id);
  }

  async createSession(session: InsertSession): Promise<Session> {
    return auth.createSession(this, session);
  }

  async getSessionByToken(token: string): Promise<(Session & { user: User }) | undefined> {
    return auth.getSessionByToken(this, token);
  }

  async deleteSession(token: string): Promise<void> {
    return auth.deleteSession(this, token);
  }

  async deleteSessionsForUser(userId: number): Promise<void> {
    return auth.deleteSessionsForUser(this, userId);
  }

  async getAccountDeletionPlan(userId: number): Promise<AccountDeletionPlan> {
    return accountDeletionMem.getAccountDeletionPlan(this as never, userId);
  }

  async deleteAccountData(userId: number, objectKeys: readonly string[], opts?: AccountDeletionOptions): Promise<void> {
    return accountDeletionMem.deleteAccountData(this as never, userId, objectKeys, opts);
  }

  async recordPendingVoiceDeletions(items: readonly VoiceEmbeddingItem[]): Promise<void> {
    accountDeletionMem.recordPendingVoiceDeletions(this as never, items);
  }

  async listPendingVoiceDeletions(limit: number): Promise<PendingVoiceDeletion[]> {
    return accountDeletionMem.listPendingVoiceDeletions(this as never, limit);
  }

  async clearPendingVoiceDeletions(items: readonly VoiceEmbeddingItem[]): Promise<void> {
    accountDeletionMem.clearPendingVoiceDeletions(this as never, items);
  }

  async recordPendingVoiceDeletionFailure(items: readonly VoiceEmbeddingItem[], error: string): Promise<void> {
    accountDeletionMem.recordPendingVoiceDeletionFailure(this as never, items, error);
  }

  async oldestPendingDeletionRequests(): Promise<{ objects: Date | null; voice: Date | null }> {
    return accountDeletionMem.oldestPendingDeletionRequests(this as never);
  }

  async listAccountDeletions(opts?: { since?: Date }): Promise<AccountDeletionRecord[]> {
    return accountDeletionMem.listAccountDeletions(this as never, opts);
  }

  async listPendingObjectDeletions(limit: number): Promise<PendingObjectDeletion[]> {
    return accountDeletionMem.listPendingObjectDeletions(this as never, limit);
  }

  async clearPendingObjectDeletion(objectKey: string): Promise<void> {
    accountDeletionMem.clearPendingObjectDeletion(this as never, objectKey);
  }

  async recordPendingObjectDeletionFailure(objectKey: string, error: string): Promise<void> {
    accountDeletionMem.recordPendingObjectDeletionFailure(this as never, objectKey, error);
  }

  async deleteExpiredSessions(now?: Date): Promise<number> {
    return auth.deleteExpiredSessions(this, now);
  }

  async getFirstUser(): Promise<User | undefined> {
    return auth.getFirstUser(this);
  }

  async deletePasswordResetTokensForUser(userId: number): Promise<void> {
    return auth.deletePasswordResetTokensForUser(this, userId);
  }

  async createPasswordResetToken(args: {
    userId: number;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }> {
    return auth.createPasswordResetToken(this, args);
  }

  async getPasswordResetByTokenHash(
    tokenHash: string,
  ): Promise<{ id: number; userId: number; expiresAt: Date } | undefined> {
    return auth.getPasswordResetByTokenHash(this, tokenHash);
  }

  async deletePasswordResetToken(id: number): Promise<void> {
    return auth.deletePasswordResetToken(this, id);
  }

  async deletePasswordResetOtpsForUser(userId: number): Promise<void> {
    return auth.deletePasswordResetOtpsForUser(this, userId);
  }

  async createPasswordResetOtp(args: {
    userId: number;
    otpHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }> {
    return auth.createPasswordResetOtp(this, args);
  }

  async getPasswordResetOtpForUser(
    userId: number,
  ): Promise<{ id: number; otpHash: string; expiresAt: Date; attempts: number } | undefined> {
    return auth.getPasswordResetOtpForUser(this, userId);
  }

  async incrementPasswordResetOtpAttempts(id: number): Promise<void> {
    return auth.incrementPasswordResetOtpAttempts(this, id);
  }

  async claimPasswordResetOtpAttempt(id: number, maxAttempts: number): Promise<boolean> {
    return auth.claimPasswordResetOtpAttempt(this, id, maxAttempts);
  }

  async consumePasswordResetToken(tokenHash: string, now: Date): Promise<{ userId: number } | undefined> {
    return auth.consumePasswordResetToken(this, tokenHash, now);
  }

  async createEmailDelivery(delivery: InsertEmailDelivery): Promise<EmailDelivery> {
    return mail.createEmailDelivery(this, delivery);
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
    return mail.updateEmailDelivery(this, id, updates);
  }

  async getEmailDeliveryByProviderMessageId(providerMessageId: string): Promise<EmailDelivery | undefined> {
    return mail.getEmailDeliveryByProviderMessageId(this, providerMessageId);
  }

  async createEmailDeliveryEvent(event: InsertEmailDeliveryEvent): Promise<EmailDeliveryEvent | undefined> {
    return mail.createEmailDeliveryEvent(this, event);
  }

  async upsertMailProviderConnection(
    connection: InsertMailProviderConnection,
  ): Promise<MailProviderConnection> {
    return mail.upsertMailProviderConnection(this, connection);
  }

  async getMailProviderConnectionByProviderAndMailbox(
    provider: MailProviderConnection["provider"],
    mailboxAddress: string | null,
  ): Promise<MailProviderConnection | undefined> {
    return mail.getMailProviderConnectionByProviderAndMailbox(this, provider, mailboxAddress);
  }

  async getMailProviderConnection(id: number): Promise<MailProviderConnection | undefined> {
    return mail.getMailProviderConnection(this, id);
  }

  async upsertMailbox(mailbox: InsertMailbox): Promise<Mailbox> {
    return mail.upsertMailbox(this, mailbox);
  }

  async getMailboxByAddress(connectionId: number, address: string): Promise<Mailbox | undefined> {
    return mail.getMailboxByAddress(this, connectionId, address);
  }

  async getMailbox(id: number): Promise<Mailbox | undefined> {
    return mail.getMailbox(this, id);
  }

  async upsertMailSyncCursor(cursor: InsertMailSyncCursor): Promise<MailSyncCursor> {
    return mail.upsertMailSyncCursor(this, cursor);
  }

  async getMailSyncCursor(connectionId: number, cursorType: string): Promise<MailSyncCursor | undefined> {
    return mail.getMailSyncCursor(this, connectionId, cursorType);
  }

  async upsertMailMessage(message: InsertMailMessage): Promise<MailMessage> {
    return mail.upsertMailMessage(this, message);
  }

  async getMailMessageBySourceUrl(sourceMessageUrl: string): Promise<MailMessage | undefined> {
    return mail.getMailMessageBySourceUrl(this, sourceMessageUrl);
  }

  async listMailMessages(mailboxId: number, limit = 50): Promise<MailMessage[]> {
    return mail.listMailMessages(this, mailboxId, limit);
  }

  async getMailMessage(id: number): Promise<MailMessage | undefined> {
    return mail.getMailMessage(this, id);
  }

  async replaceMailAttachments(messageId: number, attachments: InsertMailAttachment[]): Promise<MailAttachment[]> {
    return mail.replaceMailAttachments(this, messageId, attachments);
  }

  async listMailAttachments(messageId: number): Promise<MailAttachment[]> {
    return mail.listMailAttachments(this, messageId);
  }

  async upsertEmailInboxMessage(message: InsertEmailInboxMessage): Promise<EmailInboxMessage> {
    return mail.upsertEmailInboxMessage(this, message);
  }

  async listEmailInboxMessages(limit = 50): Promise<EmailInboxMessage[]> {
    return mail.listEmailInboxMessages(this, limit);
  }

  async getEmailInboxMessage(id: number): Promise<EmailInboxMessage | undefined> {
    return mail.getEmailInboxMessage(this, id);
  }

  async createSessionLog(log: InsertSessionLog): Promise<SessionLog> {
    return sessionLogs.createSessionLog(this, log);
  }

  async getSessionLogs(
    childId: number,
    limitOrOptions?: number | { limit?: number; offset?: number; since?: Date; eventType?: string },
    offsetArg?: number,
  ): Promise<SessionLog[]> {
    return sessionLogs.getSessionLogs(this, childId, limitOrOptions, offsetArg);
  }

  async countSessionLogsByDay(
    childId: number,
    options: { since: Date; eventType?: string },
  ): Promise<Array<{ day: string; count: number }>> {
    return sessionLogs.countSessionLogsByDay(this, childId, options);
  }

  async createVoiceUsageEvent(event: InsertVoiceUsageEvent): Promise<VoiceUsageEvent | null> {
    return voice.createVoiceUsageEvent(this, event);
  }

  async listVoiceUsageEvents(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<VoiceUsageEvent[]> {
    return voice.listVoiceUsageEvents(this, childId, options);
  }

  async getVoiceUsageSummary(childId: number, sampleEnrolled: boolean): Promise<VoiceUsageSummary> {
    return voice.getVoiceUsageSummary(this, childId, sampleEnrolled);
  }

  async createVoiceSystemEvent(event: InsertVoiceSystemEvent): Promise<VoiceSystemEvent> {
    return voice.createVoiceSystemEvent(this, event);
  }

  async getVoiceSystemSummary(): Promise<VoiceSystemSummary> {
    return voice.getVoiceSystemSummary(this);
  }

  async ensurePronunciationSeeds(seeds: readonly PronunciationSeed[]): Promise<void> {
    return pronunciation.ensurePronunciationSeeds(this, seeds);
  }

  async listPronunciationOverrides(childId: number | null): Promise<PronunciationOverride[]> {
    return pronunciation.listPronunciationOverrides(this, childId);
  }

  async upsertPronunciationOverride(write: PronunciationOverrideWrite): Promise<PronunciationOverride> {
    return pronunciation.upsertPronunciationOverride(this, write);
  }

  async deletePronunciationOverride(id: number, childId: number): Promise<boolean> {
    return pronunciation.deletePronunciationOverride(this, id, childId);
  }

  async getVoiceEnrollmentId(childId: number): Promise<string | null> {
    return voiceEnrollments.getVoiceEnrollmentId(this, childId);
  }

  async setVoiceEnrollmentId(childId: number, enrollmentId: string): Promise<void> {
    return voiceEnrollments.setVoiceEnrollmentId(this, childId, enrollmentId);
  }

  async clearVoiceEnrollmentId(childId: number): Promise<void> {
    return voiceEnrollments.clearVoiceEnrollmentId(this, childId);
  }

  async createAdaptiveStateSnapshot(
    row: InsertAdaptiveStateSnapshotRow,
  ): Promise<AdaptiveStateSnapshotRow> {
    return adaptive.createAdaptiveStateSnapshot(this, row);
  }

  async getLatestAdaptiveStateSnapshot(childId: number): Promise<AdaptiveStateSnapshot | undefined> {
    return adaptive.getLatestAdaptiveStateSnapshot(this, childId);
  }

  async listAdaptiveStateSnapshots(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<AdaptiveStateSnapshot[]> {
    return adaptive.listAdaptiveStateSnapshots(this, childId, options);
  }

  async createAdaptiveAuditEvent(
    row: InsertAdaptiveAuditEventRow,
  ): Promise<AdaptiveAuditEventRow> {
    return adaptive.createAdaptiveAuditEvent(this, row);
  }

  async listAdaptiveAuditEvents(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<AdaptiveAuditEntry[]> {
    return adaptive.listAdaptiveAuditEvents(this, childId, options);
  }

  async listAdaptiveHistoryEntries(
    childId: number,
    options?: { limit?: number; offset?: number },
  ) {
    return adaptive.listAdaptiveHistoryEntries(this, childId, options);
  }

  async createAdaptiveStateTransition(args: {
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
    return adaptive.createAdaptiveStateTransition(this, args);
  }

  async insertInstructionalDecision(row: {
    childId: number;
    decision: import("@shared/instructional-safety").InstructionalSafetyDecision;
  }) {
    return instructionalSafety.insertInstructionalDecision(this, row);
  }

  async listInstructionalDecisions(
    childId: number,
    options?: { limit?: number; offset?: number },
  ) {
    return instructionalSafety.listInstructionalDecisions(this, childId, options);
  }

  async insertInstructionalReviewQueueItem(row: Parameters<IStorage["insertInstructionalReviewQueueItem"]>[0]) {
    return instructionalSafety.insertInstructionalReviewQueueItem(this, row);
  }

  async listInstructionalReviewQueue(
    childId: number,
    options?: Parameters<IStorage["listInstructionalReviewQueue"]>[1],
  ) {
    return instructionalSafety.listInstructionalReviewQueue(this, childId, options);
  }

  async getInstructionalReviewQueueItem(id: number) {
    return instructionalSafety.getInstructionalReviewQueueItem(this, id);
  }

  async decideInstructionalReviewQueueItem(args: Parameters<IStorage["decideInstructionalReviewQueueItem"]>[0]) {
    return instructionalSafety.decideInstructionalReviewQueueItem(this, args);
  }

  async upsertPlayCommDraft(input: Parameters<IStorage["upsertPlayCommDraft"]>[0]) {
    return playComm.upsertPlayCommDraft(this, input);
  }

  async getPlayCommMessage(id: string) {
    return playComm.getPlayCommMessage(this, id);
  }

  async sendPlayCommMessage(id: string) {
    return playComm.sendPlayCommMessage(this, id);
  }

  async deletePlayCommDraft(id: string) {
    return playComm.deletePlayCommDraft(this, id);
  }

  async insertFunctionalSupportEvent(row: Parameters<IStorage["insertFunctionalSupportEvent"]>[0]) {
    return playComm.insertFunctionalSupportEvent(this, row);
  }

  async getFunctionalSupportEvent(id: number) {
    return playComm.getFunctionalSupportEvent(this, id);
  }

  async listFunctionalSupportEvents(
    childId: number,
    options?: Parameters<IStorage["listFunctionalSupportEvents"]>[1],
  ) {
    return playComm.listFunctionalSupportEvents(this, childId, options);
  }

  async listRepairEvents(childId: number, options?: Parameters<IStorage["listRepairEvents"]>[1]) {
    return playComm.listRepairEvents(this, childId, options);
  }

  async insertPartnerResponseEvent(row: Parameters<IStorage["insertPartnerResponseEvent"]>[0]) {
    return playComm.insertPartnerResponseEvent(this, row);
  }

  async insertRepairEvent(row: Parameters<IStorage["insertRepairEvent"]>[0]) {
    return playComm.insertRepairEvent(this, row);
  }

  async listFunctionalSupportPlans(childId: number) {
    return playComm.listFunctionalSupportPlans(this, childId);
  }

  async getFunctionalSupportPlan(id: string) {
    return playComm.getFunctionalSupportPlan(this, id);
  }

  async upsertFunctionalSupportPlan(row: Parameters<IStorage["upsertFunctionalSupportPlan"]>[0]) {
    return playComm.upsertFunctionalSupportPlan(this, row);
  }

  async getPrompts(): Promise<Prompt[]> {
    return sessionLogs.getPrompts(this);
  }

  async createPrompt(prompt: InsertPrompt): Promise<Prompt> {
    return sessionLogs.createPrompt(this, prompt);
  }

  async getLatestSkillAssessment(childId: number): Promise<SkillAssessment | undefined> {
    return assessmentDomain.getLatestSkillAssessment(this, childId);
  }

  async updateLatestSkillAssessmentAiSummary(childId: number, aiSummary: string): Promise<SkillAssessment | undefined> {
    return assessmentDomain.updateLatestSkillAssessmentAiSummary(this, childId, aiSummary);
  }

  async createSkillAssessment(
    assessment: InsertSkillAssessment & {
      itemResponses?: Array<{ itemCode: string; response: number }>;
    },
  ): Promise<SkillAssessment> {
    return assessmentDomain.createSkillAssessment(this, assessment);
  }

  async listAssessmentResponses(skillAssessmentId: number) {
    return assessmentDomain.listAssessmentResponses(this, skillAssessmentId);
  }

  async insertShadowScore(row: Omit<import("@shared/assessmentSchema").ShadowScoreRow, "id" | "createdAt">) {
    return assessmentDomain.insertShadowScore(this, row);
  }

  async listShadowScores(skillAssessmentId: number) {
    return assessmentDomain.listShadowScores(this, skillAssessmentId);
  }

  async listCarePlanItems(childId: number): Promise<CarePlanItem[]> {
    return behavior.listCarePlanItems(this, childId);
  }

  async replaceCarePlanItems(
    childId: number,
    items: InsertCarePlanItem[],
    audit?: { actorUserId: number },
  ): Promise<CarePlanItem[]> {
    return behavior.replaceCarePlanItems(this, childId, items, audit);
  }

  async appendCarePlanItems(childId: number, items: CarePlanPatchItem[]): Promise<CarePlanItem[]> {
    return behavior.appendCarePlanItems(this, childId, items);
  }

  async applyCarePlanWithOutcomeSnapshot(
    childId: number,
    items: CarePlanPatchItem[],
    snapshot: InsertOutcomeSnapshot,
    options?: { idempotencyKey?: string },
  ): Promise<CarePlanItem[]> {
    return behavior.applyCarePlanWithOutcomeSnapshot(this, childId, items, snapshot, options);
  }

  async recordInterventionCompletion(
    childId: number,
    completion: Omit<InsertInterventionCompletion, "childId">,
  ): Promise<InterventionCompletion> {
    return behavior.recordInterventionCompletion(this, childId, completion);
  }

  async recordInterventionCompletionOnce(
    childId: number,
    completion: Omit<InsertInterventionCompletion, "childId">,
    restMs: number,
  ) {
    return behavior.recordInterventionCompletionOnce(this, childId, completion, restMs);
  }

  async getLastCompletionsByChild(childId: number): Promise<Record<string, Date>> {
    return behavior.getLastCompletionsByChild(this, childId);
  }

  async getCompletionsSince(childId: number, since: Date): Promise<InterventionCompletion[]> {
    return behavior.getCompletionsSince(this, childId, since);
  }

  async listRuleEffectivenessInputs(since: Date) {
    return ruleEffectiveness.listRuleEffectivenessInputs(this, since);
  }

  async recordRuleEffectiveness(
    weeks: Parameters<IStorage["recordRuleEffectiveness"]>[0],
    flags: Parameters<IStorage["recordRuleEffectiveness"]>[1],
  ) {
    return ruleEffectiveness.recordRuleEffectiveness(this, weeks, flags);
  }

  async listRuleEffectivenessWeeks() {
    return ruleEffectiveness.listRuleEffectivenessWeeks(this);
  }

  async listRuleEffectivenessFlags() {
    return ruleEffectiveness.listRuleEffectivenessFlags(this);
  }

  async recordEvidenceFeedback(row: Parameters<IStorage["recordEvidenceFeedback"]>[0]) {
    return evidenceFeedbackMem.recordEvidenceFeedback(this, row);
  }

  async countEvidenceFeedbackSince(householdId: number, since: Date) {
    return evidenceFeedbackMem.countEvidenceFeedbackSince(this, householdId, since);
  }

  async listEvidenceMarksSince(weekStart: string) {
    return evidenceFeedbackMem.listEvidenceMarksSince(this, weekStart);
  }

  async latestEvidenceWeights() {
    return evidenceFeedbackMem.latestEvidenceWeights(this);
  }

  async insertEvidenceWeights(version: number, weights: Parameters<IStorage["insertEvidenceWeights"]>[1]) {
    return evidenceFeedbackMem.insertEvidenceWeights(this, version, weights);
  }

  async recordCaregiverOutcomeReport(row: Parameters<IStorage["recordCaregiverOutcomeReport"]>[0]) {
    return outcomeReportsMem.recordCaregiverOutcomeReport(this, row);
  }

  async listCaregiverOutcomeReports(childId: number, since: Date) {
    return outcomeReportsMem.listCaregiverOutcomeReports(this, childId, since);
  }

  async listCarePlanReplaceAudits(childId: number, ids: readonly number[]) {
    return outcomeReportsMem.listCarePlanReplaceAudits(this, childId, ids);
  }

  async listLatestCaregiverOutcomeReports(childId: number) {
    return outcomeReportsMem.listLatestCaregiverOutcomeReports(this, childId);
  }

  async insertTherapistReview(row: Parameters<IStorage["insertTherapistReview"]>[0]) {
    return therapistReviewsMem.insertTherapistReview(this, row);
  }

  async getTherapistReview(id: number) {
    return therapistReviewsMem.getTherapistReview(this, id);
  }

  async updateTherapistReviewIf(...args: Parameters<IStorage["updateTherapistReviewIf"]>) {
    return therapistReviewsMem.updateTherapistReviewIf(this, ...args);
  }

  async listTherapistReviews(childId: number) {
    return therapistReviewsMem.listTherapistReviews(this, childId);
  }

  async listTileIcons(childId: number) {
    return tileIconsMem.listTileIcons(this, childId);
  }

  async getTileIcon(childId: number, tileId: string) {
    return tileIconsMem.getTileIcon(this, childId, tileId);
  }

  async countTileIcons(childId: number) {
    return tileIconsMem.countTileIcons(this, childId);
  }

  async upsertTileIcon(write: import("./types").TileIconWrite) {
    return tileIconsMem.upsertTileIcon(this, write);
  }

  async deleteTileIcon(childId: number, tileId: string) {
    return tileIconsMem.deleteTileIcon(this, childId, tileId);
  }

  async insertOutcomeSnapshot(childId: number, snapshot: InsertOutcomeSnapshot): Promise<void> {
    return behavior.insertOutcomeSnapshot(this, childId, snapshot);
  }

  async listOutcomeSnapshots(childId: number, limit = 50): Promise<OutcomeSnapshot[]> {
    return behavior.listOutcomeSnapshots(this, childId, limit);
  }

  async ingestTabletEvents(childId: number, events: InsertTabletEvent[]): Promise<{ accepted: number; deduped: number }> {
    return behavior.ingestTabletEvents(this, childId, events);
  }

  async listTabletEvents(
    childId: number,
    options?: BehaviorEventListOptions & { eventType?: TabletEvent["eventType"] },
  ): Promise<TabletEvent[]> {
    return behavior.listTabletEvents(this, childId, options);
  }

  async createBehaviorEvent(event: InsertBehaviorEvent): Promise<BehaviorEvent> {
    return behavior.createBehaviorEvent(this, event);
  }

  async listBehaviorEvents(
    childId: number,
    options?: BehaviorEventListOptions & { severity?: BehaviorEvent["severity"] },
  ): Promise<BehaviorEvent[]> {
    return behavior.listBehaviorEvents(this, childId, options);
  }

  async countBehaviorEventsInWindow(childId: number, since: Date, until: Date): Promise<number> {
    return behavior.countBehaviorEventsInWindow(this, childId, since, until);
  }

  async countTabletEventsInWindow(childId: number, since: Date, until: Date): Promise<number> {
    return behavior.countTabletEventsInWindow(this, childId, since, until);
  }

  async deleteBehaviorDataForChild(childId: number): Promise<void> {
    return behavior.deleteBehaviorDataForChild(this, childId);
  }

  async cleanupExpiredApplyIdempotency(olderThan: Date): Promise<number> {
    return behavior.cleanupExpiredApplyIdempotency(this, olderThan);
  }

  async createTherapistInvite(row: Parameters<IStorage["createTherapistInvite"]>[0]): Promise<TherapistInvite> {
    return behavior.createTherapistInvite(this, row);
  }

  async getTherapistInviteByTokenHash(tokenHash: string) {
    return behavior.getTherapistInviteByTokenHash(this, tokenHash);
  }

  async getTherapistInviteById(id: number) {
    return behavior.getTherapistInviteById(this, id);
  }

  async listTherapistInvites(caregiverId: number, childId?: number) {
    return behavior.listTherapistInvites(this, caregiverId, childId);
  }

  async acceptTherapistInvite(row: Parameters<IStorage["acceptTherapistInvite"]>[0]) {
    return behavior.acceptTherapistInvite(this, row);
  }

  async updateTherapistInvite(id: number, updates: Partial<TherapistInvite>) {
    return behavior.updateTherapistInvite(this, id, updates);
  }

  async createTherapistChildLink(row: Parameters<IStorage["createTherapistChildLink"]>[0]) {
    return behavior.createTherapistChildLink(this, row);
  }

  async getTherapistChildLink(therapistId: number, childId: number) {
    return behavior.getTherapistChildLink(this, therapistId, childId);
  }

  async revokeTherapistLink(linkId: number, revokedBy: number) {
    return behavior.revokeTherapistLink(this, linkId, revokedBy);
  }

  async listTherapistChildLinksForTherapist(therapistId: number) {
    return behavior.listTherapistChildLinksForTherapist(this, therapistId);
  }

  async getLinkedTherapistsForChild(childId: number) {
    return behavior.getLinkedTherapistsForChild(this, childId);
  }

  async getActiveChildIdsForCrisisSweep(days: number) {
    return behavior.getActiveChildIdsForCrisisSweep(this, days);
  }

  async listCrisisSignalSnapshots(childId: number, limit: number): Promise<CrisisSignalSnapshot[]> {
    return behavior.listCrisisSignalSnapshots(this, childId, limit);
  }

  async insertCrisisSignalSnapshot(snapshot: InsertCrisisSignalSnapshot): Promise<CrisisSignalSnapshot> {
    return behavior.insertCrisisSignalSnapshot(this, snapshot);
  }

  async insertCrisisEvent(event: InsertCrisisEvent): Promise<CrisisEvent> {
    return behavior.insertCrisisEvent(this, event);
  }

  async getOpenCrisisEvent(childId: number, triggerType: CrisisTriggerType) {
    return behavior.getOpenCrisisEvent(this, childId, triggerType);
  }

  async getCrisisEvent(id: number) {
    return behavior.getCrisisEvent(this, id);
  }

  async listCrisisEventsForChild(childId: number) {
    return behavior.listCrisisEventsForChild(this, childId);
  }

  async listUnacknowledgedCrisisEvents(firedBefore: Date) {
    return behavior.listUnacknowledgedCrisisEvents(this, firedBefore);
  }

  async claimCrisisReminder(id: number, at: Date) {
    return behavior.claimCrisisReminder(this, id, at);
  }

  async updateCrisisEventStatus(id: number, fields: Parameters<IStorage["updateCrisisEventStatus"]>[1]) {
    return behavior.updateCrisisEventStatus(this, id, fields);
  }

  async insertCrisisAlertDelivery(row: Parameters<IStorage["insertCrisisAlertDelivery"]>[0]) {
    return behavior.insertCrisisAlertDelivery(this, row);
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
    return behavior.updateCrisisAlertDelivery(this, crisisEventId, recipientId, channel, status, failureReason, attemptCount, lastAttemptAt);
  }

  async claimCrisisEmailRetry(crisisEventId: number, recipientId: number, attemptCount: number, at: Date) {
    return behavior.claimCrisisEmailRetry(this, crisisEventId, recipientId, attemptCount, at);
  }

  async listFailedCrisisEmailDeliveries() {
    return behavior.listFailedCrisisEmailDeliveries(this);
  }

  async listCrisisAlertDeliveriesForRecipient(crisisEventId: number, recipientId: number) {
    return behavior.listCrisisAlertDeliveriesForRecipient(this, crisisEventId, recipientId);
  }

  async getCrisisSuppressionRules(childId: number) {
    return behavior.getCrisisSuppressionRules(this, childId);
  }

  async upsertCrisisSuppressionRule(row: Parameters<IStorage["upsertCrisisSuppressionRule"]>[0]) {
    return behavior.upsertCrisisSuppressionRule(this, row);
  }

  async getLearnerProfile(childId: number): Promise<LearnerProfileRow | undefined> {
    return behavior.getLearnerProfile(this, childId);
  }

  async upsertLearnerProfile(
    childId: number,
    profile: Omit<InsertLearnerProfile, "childId">,
  ): Promise<LearnerProfileRow> {
    return behavior.upsertLearnerProfile(this, childId, profile);
  }

  async listSkillTargets(childId: number): Promise<SkillTargetRow[]> {
    return behavior.listSkillTargets(this, childId);
  }

  async listSkillSessionLogs(childId: number, options?: { limit?: number }): Promise<SkillSessionLogRow[]> {
    return behavior.listSkillSessionLogs(this, childId, options);
  }

  async logTherapistAccess(): Promise<void> {
    /* no-op in memory */
  }

  async listItemBank(domain?: string): Promise<import("@shared/assessmentSchema").ItemBankRow[]> {
    return assessmentDomain.listItemBankMemory(this, domain);
  }

  async getLapStarBalance(childId: number) {
    return lapStars.getLapStarBalance(this, childId);
  }

  async recordLapStarDelta(input: { childId: number; delta: number; reason: string }) {
    return lapStars.recordLapStarDelta(this, input);
  }

  async getLapThemePreference(childId: number) {
    return lapThemePreferenceMem.getLapThemePreference(this, childId);
  }

  async putLapThemePreference(
    input: Parameters<IStorage["putLapThemePreference"]>[0],
  ) {
    return lapThemePreferenceMem.putLapThemePreference(this, input);
  }

  async countLapThemePrefAudit(childId: number) {
    return lapThemePreferenceMem.countLapThemePrefAudit(this, childId);
  }

  async getParentalControls(userId: number) {
    return parentalControlsMem.getParentalControls(this, userId);
  }

  async setParentalPin(userId: number, pinHash: string) {
    return parentalControlsMem.setParentalPin(this, userId, pinHash);
  }

  async setParentalPinLockEnabled(userId: number, enabled: boolean) {
    return parentalControlsMem.setParentalPinLockEnabled(this, userId, enabled);
  }

  async recordParentalPinFailure(userId: number) {
    return parentalControlsMem.recordParentalPinFailure(this, userId);
  }

  async recordParentalPinSuccess(userId: number) {
    return parentalControlsMem.recordParentalPinSuccess(this, userId);
  }

  async setParentalPinResetCode(userId: number, codeHash: string, expiresAt: Date) {
    return parentalControlsMem.setParentalPinResetCode(this, userId, codeHash, expiresAt);
  }

  async incrementParentalPinResetAttempts(userId: number) {
    return parentalControlsMem.incrementParentalPinResetAttempts(this, userId);
  }

  async clearParentalPinResetCode(userId: number) {
    return parentalControlsMem.clearParentalPinResetCode(this, userId);
  }

  async resetParentalPinWithCode(userId: number, codeHash: string, newPinHash: string, now: Date) {
    return parentalControlsMem.resetParentalPinWithCode(this, userId, codeHash, newPinHash, now);
  }

  async getChildScreenTimeUsage(childId: number, usageDate: string) {
    return parentalControlsMem.getChildScreenTimeUsage(this, childId, usageDate);
  }

  async incrementChildScreenTimeUsage(childId: number, usageDate: string, deltaMinutes: number) {
    return parentalControlsMem.incrementChildScreenTimeUsage(this, childId, usageDate, deltaMinutes);
  }

  async grantExtraScreenTimeMinutes(childId: number, usageDate: string, minutes: number) {
    return parentalControlsMem.grantExtraScreenTimeMinutes(this, childId, usageDate, minutes);
  }

  async getPlaytimeSession(childId: number) {
    return playtimeSessionsMem.getPlaytimeSession(this, childId);
  }

  async upsertPlaytimeSessionState(
    childId: number,
    update: Parameters<IStorage["upsertPlaytimeSessionState"]>[1],
  ) {
    return playtimeSessionsMem.upsertPlaytimeSessionState(this, childId, update);
  }

  async updatePlaytimeSessionStateIfUnchanged(
    childId: number,
    expected: import("./db/playtimeSessions").PlaytimeSessionVersion,
    update: Parameters<IStorage["upsertPlaytimeSessionState"]>[1],
  ) {
    return playtimeSessionsMem.updatePlaytimeSessionStateIfUnchanged(this, childId, expected, update);
  }

  async markPlaytimeRequiredActivityComplete(childId: number, subdomainId: string): Promise<boolean> {
    return playtimeSessionsMem.markPlaytimeRequiredActivityComplete(this, childId, subdomainId);
  }

  async getChildModeLock(tokenHash: string) {
    return childModeLocksMem.getChildModeLock(this, tokenHash);
  }

  async setChildModeLock(tokenHash: string, values: { userId: number; childId: number }) {
    return childModeLocksMem.setChildModeLock(this, tokenHash, values);
  }

  async clearChildModeLock(tokenHash: string) {
    return childModeLocksMem.clearChildModeLock(this, tokenHash);
  }

  async getPlaytimeSettings(childId: number) {
    return playtimeSettingsMem.getPlaytimeSettings(this, childId);
  }

  async upsertPlaytimeSettings(
    childId: number,
    settings: Parameters<IStorage["upsertPlaytimeSettings"]>[1],
  ) {
    return playtimeSettingsMem.upsertPlaytimeSettings(this, childId, settings);
  }

  async recordWorldActivityIfNew(
    childId: number,
    trialId: string,
    locationId: Parameters<IStorage["recordWorldActivityIfNew"]>[2],
  ) {
    return playtimeWorldActivityLedgerMem.recordWorldActivityIfNew(this, childId, trialId, locationId);
  }

  async getWorldActivityCountsByLocation(childId: number) {
    return playtimeWorldActivityLedgerMem.getWorldActivityCountsByLocation(this, childId);
  }

  async getPlaytimeWorldVisit(childId: number) {
    return playtimeWorldActivityLedgerMem.getPlaytimeWorldVisit(this, childId);
  }

  async setPlaytimeWorldVisit(
    childId: number,
    lastVisitedLocationId: Parameters<IStorage["setPlaytimeWorldVisit"]>[1],
  ) {
    return playtimeWorldActivityLedgerMem.setPlaytimeWorldVisit(this, childId, lastVisitedLocationId);
  }

  async recordWorldProgressIfNew(childId: number, itemId: string) {
    return playtimeWorldProgressMem.recordWorldProgressIfNew(this, childId, itemId);
  }

  async getEarnedWorldItemIds(childId: number) {
    return playtimeWorldProgressMem.getEarnedWorldItemIds(this, childId);
  }

  async getPlaytimeWorldCustomization(childId: number) {
    return playtimeWorldProgressMem.getPlaytimeWorldCustomization(this, childId);
  }

  async setPlaytimeWorldCustomizationChoice(childId: number, optionId: string, valueId: string) {
    return playtimeWorldProgressMem.setPlaytimeWorldCustomizationChoice(this, childId, optionId, valueId);
  }

  async resetPlaytimeWorld(childId: number, actorUserId: number) {
    return playtimeWorldProgressMem.resetPlaytimeWorld(this, childId, actorUserId);
  }

  async countPlaytimeWorldResetAudit(childId: number) {
    return playtimeWorldProgressMem.countPlaytimeWorldResetAudit(this, childId);
  }

  async provisionSyntheticPool(password: string) {
    return synthetics.provisionSyntheticPool(this, password);
  }
  async provisionDisposableSyntheticAccount(password: string) {
    return synthetics.provisionDisposableSyntheticAccount(this, password);
  }
  async listSyntheticSweepCandidates(signupMinAgeMs: number) {
    return synthetics.listSyntheticSweepCandidates(this, signupMinAgeMs);
  }
  async leaseSyntheticAccount(persona: Parameters<IStorage["leaseSyntheticAccount"]>[0]) {
    return synthetics.leaseSyntheticAccount(this, persona);
  }
  async releaseSyntheticAccount(publicId: string) {
    return synthetics.releaseSyntheticAccount(this, publicId);
  }
  async getSyntheticAccountByUserId(userId: number) {
    return synthetics.getSyntheticAccountByUserId(this, userId);
  }
  async getSyntheticAccountByPublicId(publicId: string) {
    return synthetics.getSyntheticAccountByPublicId(this, publicId);
  }
  async countLeasedSyntheticAccounts() {
    return synthetics.countLeasedSyntheticAccounts(this);
  }
  async resetSyntheticNewCaregiverAccounts() {
    return synthetics.resetSyntheticNewCaregiverAccounts(this);
  }

  async insertOutboxEvent(row: InsertOutboxEvent): Promise<OutboxEvent> {
    return outbox.insertOutboxEvent(this, row);
  }

  async claimUnpublishedOutboxEvents(opts: {
    limit: number;
    maxAttempts: number;
  }): Promise<OutboxEvent[]> {
    return outbox.claimUnpublishedOutboxEvents(this, opts);
  }

  async markOutboxPublished(ids: number[], publishedAt: Date): Promise<void> {
    return outbox.markOutboxPublished(this, ids, publishedAt);
  }

  async recordOutboxPublishFailure(id: number, error: string): Promise<void> {
    return outbox.recordOutboxPublishFailure(this, id, error);
  }

  async processUnpublishedOutboxBatch(
    opts: { limit: number; maxAttempts: number },
    handler: (row: OutboxEvent) => Promise<"published" | "failed">,
  ): Promise<{ published: number; failed: number }> {
    return outbox.processUnpublishedOutboxBatch(this, opts, handler);
  }

  async countStuckOutboxEvents(maxAttempts: number): Promise<number> {
    return outbox.countStuckOutboxEvents(this, maxAttempts);
  }

  async countPendingOutboxEvents(maxAttempts: number): Promise<number> {
    return outbox.countPendingOutboxEvents(this, maxAttempts);
  }

  async oldestPendingOutboxCreatedAt(maxAttempts: number): Promise<Date | null> {
    return outbox.oldestPendingOutboxCreatedAt(this, maxAttempts);
  }

}
