import type {
  PronunciationOverride,
  PronunciationOverrideWrite,
  PronunciationSeed,
} from "@shared/pronunciation/types";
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
  VoiceSystemSummary,
  VoiceUsageEvent,
  VoiceUsageSummary,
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
  CrisisStatus,
  InsertInterventionCompletion,
  AdaptiveAuditEventRow,
  AdaptiveStateSnapshotRow,
  LearnerProfileRow,
  InsertLearnerProfile,
  SkillTargetRow,
  SkillSessionLogRow,
  SyntheticAccountRow,
  CommunicationMessageRow,
  FunctionalSupportPlanRow,
  FunctionalSupportEventRow,
  PartnerResponseEventRow,
  RepairEventRow,
} from "@shared/schema";
import type { CarePlanPatchItem } from "@shared/behavior/carePlanPatch";
import type { AdaptiveEventRecord } from "@shared/adaptive/events";
import type { AdaptiveAuditEntry, AdaptiveStateSnapshot } from "@shared/adaptive/snapshots";
import type { SyntheticPoolPersona } from "@shared/synthetics/scenario";

/** Cursor pagination: ORDER BY occurred_at DESC, id DESC. Exclusive cursor. */
export type BehaviorEventListOptions = {
  limit?: number;
  offset?: number;
  since?: Date;
  until?: Date;
  forPipeline?: boolean;
  cursorOccurredAt?: Date;
  cursorId?: number;
};

/** Plan 2.2: a clinician review flag to record (2.2b). */
export type NewRuleEffectivenessFlag = {
  rulesetVersion: string;
  ruleId: string;
  trigger: "stall_rate" | "adverse_rate" | "apply_rate";
  windowEnd: string;
  metricsJson: Record<string, number | null>;
};

/** Package 5: the fields a review's lifecycle step may set. */
/** V1-9: a sanitised tile picture to store for a child's tile. */
export type TileIconWrite = {
  childId: number;
  tileId: string;
  image: Uint8Array;
  width: number;
  height: number;
  sha256: string;
  /** V1-15: only for a typed tile (`custom-…` id), both or neither. */
  boardId?: string | null;
  words?: string | null;
};

export type TherapistReviewPatch = Partial<
  Pick<
    import("@shared/schema").TherapistReviewRow,
    "status" | "finding" | "note" | "therapistId" | "reviewedAt" | "interventionId" | "carePlanItemId" | "decision" | "decidedAt"
  >
>;

/** Plan 5.F F-3: one caregiver mark on a passage. */
export type NewEvidenceFeedback = {
  childId: number;
  householdId: number;
  evidenceId: string;
  interventionId: string;
  helpful: boolean;
  weekStart: string;
};

export type TherapistInviteSummary = Omit<TherapistInvite, "token" | "tokenHash">;

/** What account deletion must remove outside the database, besides the rows (S3-3). */
export type AccountDeletionPlan = { childIds: number[]; blobKeys: string[] };

/** Why an account was deleted (S3-4): asked for in the app, or by an operator (e.g. a restore re-apply). */
export type AccountDeletionReason = "user_request" | "operator";

/** Tombstone of a deleted account (S3-4, migration 078). */
export type AccountDeletionRecord = {
  accountId: number;
  childIds: number[];
  deletedAt: Date;
  reason: AccountDeletionReason;
};

/**
 * A voice embedding held by voice-service (S3-4): an enrollment's latents by enrollment id, or a
 * sample's reference latents by the sample's SHA-256. Both are 64 lowercase hex.
 */
export type VoiceEmbeddingItem = { kind: "enrollment" | "reference"; itemId: string };

/** A voice embedding still to delete (S3-4, migration 079). */
export type PendingVoiceDeletion = VoiceEmbeddingItem & {
  requestedAt: Date;
  attempts: number;
  lastError: string | null;
  lastAttemptAt: Date | null;
};

/** S3-4: what deleteAccountData records besides the rows. */
export type AccountDeletionOptions = {
  reason?: AccountDeletionReason;
  /** Recorded as pending in the same transaction; deleted from voice-service after commit. */
  voiceItems?: readonly VoiceEmbeddingItem[];
};

/** A stored object still to delete after an account deletion (S3-3, migration 075). */
export type PendingObjectDeletion = {
  objectKey: string;
  requestedAt: Date;
  attempts: number;
  lastError: string | null;
  lastAttemptAt: Date | null;
};

export interface IStorage {
  getChildProfile(id: number): Promise<ChildProfile | undefined>;
  updateChildProfile(id: number, profile: UpdateChildProfileRequest): Promise<ChildProfile | undefined>;
  createChildProfile(profile: InsertChildProfile): Promise<ChildProfile>;
  getChildProfilesByUserId(userId: number): Promise<ChildProfile[]>;

  provisionSyntheticPool(password: string): Promise<{ upserted: number }>;
  /** 1.3d: one caregiver with a child, leased, at the first free id in SU-900..SU-999. */
  provisionDisposableSyntheticAccount(password: string): Promise<{ publicId: string; email: string; userId: number }>;
  /** 1.3d: disposable accounts no journey holds, and per-run signup accounts at least `signupMinAgeMs` old. */
  listSyntheticSweepCandidates(signupMinAgeMs: number): Promise<number[]>;
  leaseSyntheticAccount(persona: SyntheticPoolPersona): Promise<SyntheticAccountRow | undefined>;
  releaseSyntheticAccount(publicId: string): Promise<void>;
  getSyntheticAccountByUserId(userId: number): Promise<SyntheticAccountRow | undefined>;
  getSyntheticAccountByPublicId(publicId: string): Promise<SyntheticAccountRow | undefined>;
  countLeasedSyntheticAccounts(): Promise<number>;
  resetSyntheticNewCaregiverAccounts(): Promise<{ resetUsers: number }>;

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
  /** S3-3: the children and mail blobs the account owns outside its rows. */
  getAccountDeletionPlan(userId: number): Promise<AccountDeletionPlan>;
  /**
   * S3-3: deletes the account, its children and everything keyed to them, and records every key in
   * `objectKeys` as pending deletion, in one transaction. S3-4: also records the tombstone (once, and
   * only for an account that existed) and `opts.voiceItems` as pending voice deletions.
   */
  deleteAccountData(userId: number, objectKeys: readonly string[], opts?: AccountDeletionOptions): Promise<void>;
  /** S3-4: records voice embeddings to delete outside account deletion (removing a child's voice). */
  recordPendingVoiceDeletions(items: readonly VoiceEmbeddingItem[]): Promise<void>;
  /** S3-4: pending voice deletions, never-tried first, then least recently tried. */
  listPendingVoiceDeletions(limit: number): Promise<PendingVoiceDeletion[]>;
  /** S3-4: voice-service confirmed these are gone. */
  clearPendingVoiceDeletions(items: readonly VoiceEmbeddingItem[]): Promise<void>;
  /** S3-4: a delete attempt failed; count it on each item. */
  recordPendingVoiceDeletionFailure(items: readonly VoiceEmbeddingItem[], error: string): Promise<void>;
  /** S3-4 (metrics): when the oldest still-pending object and voice item were requested; null when none. */
  oldestPendingDeletionRequests(): Promise<{ objects: Date | null; voice: Date | null }>;
  /** S3-4: tombstones of deleted accounts, oldest first; `since` limits to deletions at or after it. */
  listAccountDeletions(opts?: { since?: Date }): Promise<AccountDeletionRecord[]>;
  /** S3-3: pending object deletions, oldest first. */
  listPendingObjectDeletions(limit: number): Promise<PendingObjectDeletion[]>;
  /** S3-3: the object is gone; forget its record. */
  clearPendingObjectDeletion(objectKey: string): Promise<void>;
  /** S3-3: a delete attempt failed; count it and keep the error for diagnostics. */
  recordPendingObjectDeletionFailure(objectKey: string, error: string): Promise<void>;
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
  /** Atomically takes one attempt on a reset code if fewer than `maxAttempts` were taken (F-21). */
  claimPasswordResetOtpAttempt(id: number, maxAttempts: number): Promise<boolean>;
  /** Atomically deletes an unexpired reset token and returns its user, once (F-22). */
  consumePasswordResetToken(tokenHash: string, now: Date): Promise<{ userId: number } | undefined>;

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
  /** Idempotent on providerEventId: returns undefined when that provider event was already stored. */
  createEmailDeliveryEvent(event: InsertEmailDeliveryEvent): Promise<EmailDeliveryEvent | undefined>;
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

  /** Null when (childId, clientEventId) was already recorded: a re-sent device event. */
  createVoiceUsageEvent(event: InsertVoiceUsageEvent): Promise<VoiceUsageEvent | null>;
  listVoiceUsageEvents(childId: number, options?: { limit?: number; offset?: number }): Promise<VoiceUsageEvent[]>;
  getVoiceUsageSummary(childId: number, sampleEnrolled: boolean): Promise<VoiceUsageSummary>;
  createVoiceSystemEvent(event: InsertVoiceSystemEvent): Promise<VoiceSystemEvent>;
  getVoiceSystemSummary(): Promise<VoiceSystemSummary>;

  /** Adds the global seed exceptions if none exist yet. */
  ensurePronunciationSeeds(seeds: readonly PronunciationSeed[]): Promise<void>;
  /** Global overrides (child_id null), then the child's own when childId is given. */
  listPronunciationOverrides(childId: number | null): Promise<PronunciationOverride[]>;
  /** Updates the override for (childId, term) or inserts one. Terms are stored and matched lowercase; pass `term` lowercased (store.ts does). */
  upsertPronunciationOverride(write: PronunciationOverrideWrite): Promise<PronunciationOverride>;
  /** Deletes a child's own override; false when it doesn't exist or belongs to another child. */
  deletePronunciationOverride(id: number, childId: number): Promise<boolean>;

  /** Server-only voice enrollment id (VERIFY-2); null when the child has none. Never expose it to a client. */
  getVoiceEnrollmentId(childId: number): Promise<string | null>;
  /** Stores the child's enrollment id; throws InvalidVoiceEnrollmentIdError unless it is 64 lowercase hex. */
  setVoiceEnrollmentId(childId: number, enrollmentId: string): Promise<void>;
  /** Discards the child's enrollment id (no-op when there is none). */
  clearVoiceEnrollmentId(childId: number): Promise<void>;

  createAdaptiveStateSnapshot(row: InsertAdaptiveStateSnapshotRow): Promise<AdaptiveStateSnapshotRow>;
  getLatestAdaptiveStateSnapshot(childId: number): Promise<AdaptiveStateSnapshot | undefined>;
  listAdaptiveStateSnapshots(childId: number, options?: { limit?: number; offset?: number }): Promise<AdaptiveStateSnapshot[]>;
  createAdaptiveAuditEvent(row: InsertAdaptiveAuditEventRow): Promise<AdaptiveAuditEventRow>;
  listAdaptiveAuditEvents(childId: number, options?: { limit?: number; offset?: number }): Promise<AdaptiveAuditEntry[]>;
  /** History dual-read: legacy audits when V2 flag off; adaptive_events + snapshots when on. */
  listAdaptiveHistoryEntries(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<Array<{ snapshot: AdaptiveStateSnapshot; event: AdaptiveEventRecord }>>;
  /**
   * Atomically allocate the next sequence for a child, insert snapshot + audit,
   * and dedupe on eventId. Holds a per-child advisory lock (Postgres) so
   * concurrent applyAdaptiveEvent calls cannot share a sequence number.
   */
  createAdaptiveStateTransition(args: {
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
  }): Promise<{ applied: boolean; snapshot: AdaptiveStateSnapshot; audit: AdaptiveAuditEntry }>;

  insertInstructionalDecision(row: {
    childId: number;
    decision: import("@shared/instructional-safety").InstructionalSafetyDecision;
  }): Promise<{ id: number; childId: number; decision: import("@shared/instructional-safety").InstructionalSafetyDecision; createdAt: Date }>;
  listInstructionalDecisions(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<Array<{ id: number; childId: number; decision: import("@shared/instructional-safety").InstructionalSafetyDecision; createdAt: Date }>>;
  insertInstructionalReviewQueueItem(row: {
    childId: number;
    kind: import("@shared/instructional-safety").InstructionalReviewQueueKind;
    payload: Record<string, unknown>;
    status?: import("@shared/instructional-safety").InstructionalReviewQueueStatus;
  }): Promise<import("@shared/instructional-safety").InstructionalReviewQueueRow>;
  listInstructionalReviewQueue(
    childId: number,
    options?: { status?: import("@shared/instructional-safety").InstructionalReviewQueueStatus },
  ): Promise<import("@shared/instructional-safety").InstructionalReviewQueueRow[]>;
  getInstructionalReviewQueueItem(
    id: number,
  ): Promise<import("@shared/instructional-safety").InstructionalReviewQueueRow | undefined>;
  decideInstructionalReviewQueueItem(args: {
    id: number;
    status: import("@shared/instructional-safety").InstructionalReviewQueueStatus;
    decidedBy: string;
    note?: string;
  }): Promise<import("@shared/instructional-safety").InstructionalReviewQueueRow | undefined>;

  upsertPlayCommDraft(input: {
    id: string;
    childId: number;
    sessionId: string;
    deviceId: string;
    segments: CommunicationMessageRow["segments"];
    outputMode: CommunicationMessageRow["outputMode"];
    childConfirmed: boolean;
  }): Promise<CommunicationMessageRow>;
  getPlayCommMessage(id: string): Promise<CommunicationMessageRow | undefined>;
  sendPlayCommMessage(id: string): Promise<CommunicationMessageRow | undefined>;
  deletePlayCommDraft(id: string): Promise<CommunicationMessageRow | undefined>;
  insertFunctionalSupportEvent(row: {
    childId: number;
    sessionId: string;
    contextId?: string | null;
    responseId: string;
    modality: string;
    initiatedBy: "child" | "partner_assisted";
    occurredAt: Date;
  }): Promise<FunctionalSupportEventRow>;
  getFunctionalSupportEvent(id: number): Promise<FunctionalSupportEventRow | undefined>;
  listFunctionalSupportEvents(
    childId: number,
    options?: { since?: Date },
  ): Promise<FunctionalSupportEventRow[]>;
  listRepairEvents(childId: number, options?: { since?: Date }): Promise<RepairEventRow[]>;
  insertPartnerResponseEvent(row: {
    functionalSupportEventId: number;
    actionId: string;
    recordedBy: "caregiver" | "teacher" | "clinician";
    occurredAt: Date;
  }): Promise<PartnerResponseEventRow>;
  insertRepairEvent(row: {
    actionId: string;
    childId: number;
    sessionId: string;
    priorMessageId?: string | null;
    newSegmentId?: string | null;
    occurredAt: Date;
  }): Promise<RepairEventRow>;
  listFunctionalSupportPlans(childId: number): Promise<FunctionalSupportPlanRow[]>;
  getFunctionalSupportPlan(id: string): Promise<FunctionalSupportPlanRow | undefined>;
  upsertFunctionalSupportPlan(row: {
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
  }): Promise<FunctionalSupportPlanRow>;

  
  getPrompts(): Promise<Prompt[]>;
  createPrompt(prompt: InsertPrompt): Promise<Prompt>;

  getLatestSkillAssessment(childId: number): Promise<SkillAssessment | undefined>;
  createSkillAssessment(
    assessment: InsertSkillAssessment & {
      itemResponses?: Array<{ itemCode: string; response: number }>;
    },
  ): Promise<SkillAssessment>;
  updateLatestSkillAssessmentAiSummary(childId: number, aiSummary: string): Promise<SkillAssessment | undefined>;
  listAssessmentResponses(skillAssessmentId: number): Promise<import("@shared/assessmentSchema").AssessmentResponseRow[]>;
  insertShadowScore(
    row: Omit<import("@shared/assessmentSchema").ShadowScoreRow, "id" | "createdAt">,
  ): Promise<import("@shared/assessmentSchema").ShadowScoreRow>;
  listShadowScores(skillAssessmentId: number): Promise<import("@shared/assessmentSchema").ShadowScoreRow[]>;

  listCarePlanItems(childId: number): Promise<CarePlanItem[]>;
  replaceCarePlanItems(
    childId: number,
    items: InsertCarePlanItem[],
    audit?: { actorUserId: number },
  ): Promise<CarePlanItem[]>;
  appendCarePlanItems(childId: number, items: CarePlanPatchItem[]): Promise<CarePlanItem[]>;
  applyCarePlanWithOutcomeSnapshot(
    childId: number,
    items: CarePlanPatchItem[],
    snapshot: InsertOutcomeSnapshot,
    options?: { idempotencyKey?: string },
  ): Promise<CarePlanItem[]>;
  recordInterventionCompletion(
    childId: number,
    completion: Omit<InsertInterventionCompletion, "childId">,
  ): Promise<InterventionCompletion>;
  /**
   * READY-1 §1: records the completion unless one of the same idea lies within `restMs` of it (either side); then
   * returns that one as a duplicate and writes nothing. Atomic per child and idea.
   */
  recordInterventionCompletionOnce(
    childId: number,
    completion: Omit<InsertInterventionCompletion, "childId">,
    restMs: number,
  ): Promise<{ completion: InterventionCompletion; duplicate: boolean }>;
  getLastCompletionsByChild(childId: number): Promise<Record<string, Date>>;
  getCompletionsSince(childId: number, since: Date): Promise<InterventionCompletion[]>;
  insertOutcomeSnapshot(childId: number, snapshot: InsertOutcomeSnapshot): Promise<void>;
  listOutcomeSnapshots(childId: number, limit?: number): Promise<OutcomeSnapshot[]>;

  /** Plan 2.2: every rule-effectiveness input since `since`, uncapped (docs/behavior/RULE_EFFECTIVENESS.md). */
  listRuleEffectivenessInputs(since: Date): Promise<import("@shared/behavior/ruleEffectiveness").ChildInput[]>;
  /** Plan 2.2: insert-only; existing weeks and flags are left as they are. `locked: false` when another run holds it. */
  recordRuleEffectiveness(
    weeks: import("@shared/behavior/ruleEffectiveness").WeeklyRow[],
    flags: NewRuleEffectivenessFlag[],
  ): Promise<{ locked: boolean; weeksInserted: number; flagsInserted: number }>;
  /** Plan 2.2: stored closed weeks, the highest revision of each. */
  listRuleEffectivenessWeeks(): Promise<import("@shared/behavior/ruleEffectiveness").WeeklyRow[]>;
  listRuleEffectivenessFlags(): Promise<import("@shared/schema").RuleEffectivenessFlagRow[]>;
  /** Plan 5.F F-3: one mark per household, passage and week (a later mark that week replaces it). */
  recordEvidenceFeedback(row: NewEvidenceFeedback): Promise<void>;
  countEvidenceFeedbackSince(householdId: number, since: Date): Promise<number>;
  listEvidenceMarksSince(weekStart: string): Promise<import("@shared/rag/evidenceWeights").EvidenceMark[]>;
  latestEvidenceWeights(): Promise<{ version: number; weights: import("@shared/rag/evidenceWeights").EvidenceWeight[] }>;
  insertEvidenceWeights(version: number, weights: readonly import("@shared/rag/evidenceWeights").EvidenceWeight[]): Promise<void>;
  /** Consolidation package 4 (ADR-019 §4): a caregiver's report on an idea. Never read by the BLM, crisis or rule monitoring. */
  recordCaregiverOutcomeReport(row: import("@shared/schema").InsertCaregiverOutcomeReport): Promise<import("@shared/schema").CaregiverOutcomeReportRow>;
  /** The child's reports at or after `since`, newest first (at most 200). */
  listCaregiverOutcomeReports(childId: number, since: Date): Promise<import("@shared/schema").CaregiverOutcomeReportRow[]>;
  /** The newest report for each (idea, plan item) pair, at any age: what the plan shows, so a review report never quietly expires. */
  listLatestCaregiverOutcomeReports(childId: number): Promise<import("@shared/schema").CaregiverOutcomeReportRow[]>;
  /** D1: the plan replace records with these ids, for this child only. */
  listCarePlanReplaceAudits(childId: number, ids: readonly number[]): Promise<import("@shared/schema").CarePlanReplaceAuditRow[]>;
  /** Package 5: the therapist review channel (never read by the BLM, crisis or rule monitoring). */
  insertTherapistReview(row: import("@shared/schema").InsertTherapistReview): Promise<import("@shared/schema").TherapistReviewRow>;
  getTherapistReview(id: number): Promise<import("@shared/schema").TherapistReviewRow | undefined>;
  /** Applies the patch only while the row is in `expectedStatus`; undefined when it is not (wrong step or a race). */
  updateTherapistReviewIf(
    id: number,
    expectedStatus: import("@shared/behavior/therapistReviewContract").ReviewStatus,
    patch: TherapistReviewPatch,
  ): Promise<import("@shared/schema").TherapistReviewRow | undefined>;
  /** The child's reviews and requests, newest first (at most 100). */
  listTherapistReviews(childId: number): Promise<import("@shared/schema").TherapistReviewRow[]>;

  /** V1-9: a caregiver's own pictures for phrase tiles, one per child and tile (sorted by tileId). */
  listTileIcons(childId: number): Promise<import("@shared/schema").ChildTileIconRow[]>;
  getTileIcon(childId: number, tileId: string): Promise<import("@shared/schema").ChildTileIconRow | undefined>;
  countTileIcons(childId: number): Promise<number>;
  /** Inserts, or replaces the picture of an existing child and tile. */
  upsertTileIcon(write: TileIconWrite): Promise<import("@shared/schema").ChildTileIconRow>;
  /** True when a picture was removed. */
  deleteTileIcon(childId: number, tileId: string): Promise<boolean>;

  ingestTabletEvents(childId: number, events: InsertTabletEvent[]): Promise<{ accepted: number; deduped: number }>;
  listTabletEvents(
    childId: number,
    options?: BehaviorEventListOptions & { eventType?: TabletEvent["eventType"] },
  ): Promise<TabletEvent[]>;

  createBehaviorEvent(event: InsertBehaviorEvent): Promise<BehaviorEvent>;
  listBehaviorEvents(
    childId: number,
    options?: BehaviorEventListOptions & { severity?: BehaviorEvent["severity"] },
  ): Promise<BehaviorEvent[]>;
  countBehaviorEventsInWindow(childId: number, since: Date, until: Date): Promise<number>;
  countTabletEventsInWindow(childId: number, since: Date, until: Date): Promise<number>;
  /** Data-subject deletion for non-audit behavior tables (excludes crisis/audit). */
  deleteBehaviorDataForChild(childId: number): Promise<void>;
  cleanupExpiredApplyIdempotency(olderThan: Date): Promise<number>;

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

  /** SEC-2: takes the token's hash only; the token itself is never stored. */
  createTherapistInvite(row: {
    tokenHash: string;
    caregiverId: number;
    childId: number;
    inviteeEmail: string;
    expiresAt: Date;
  }): Promise<TherapistInvite>;
  getTherapistInviteByTokenHash(tokenHash: string): Promise<TherapistInvite | undefined>;
  getTherapistInviteById(id: number): Promise<TherapistInvite | undefined>;
  /** Never includes the invite token or its hash. */
  listTherapistInvites(caregiverId: number, childId?: number): Promise<TherapistInviteSummary[]>;
  /**
   * Atomically claim a pending invite (pending → accepted) and create the therapist link.
   * Returns null when the invite was no longer pending (already accepted/revoked/expired, or
   * lost a concurrent race) — in that case nothing is written.
   */
  acceptTherapistInvite(row: {
    inviteId: number;
    therapistId: number;
    childId: number;
    caregiverId: number;
    linkExpiresAt: Date | null;
  }): Promise<TherapistChildLink | null>;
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
  /** 2.5: unacknowledged (status open) alerts fired at or before `firedBefore`, oldest first. */
  listUnacknowledgedCrisisEvents(firedBefore: Date): Promise<CrisisEvent[]>;
  /** 2.5: atomically marks an alert's one reminder as sent; false if already sent or no longer unacknowledged. */
  claimCrisisReminder(id: number, at: Date): Promise<boolean>;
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
  /**
   * READY-1 §2: claims one failed email delivery for attempt `attemptCount + 1` (bumps the count, stamps the time).
   * True for exactly one caller; false when another runner already claimed it or its state changed.
   */
  claimCrisisEmailRetry(crisisEventId: number, recipientId: number, attemptCount: number, at: Date): Promise<boolean>;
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
  /** Unpublished rows with attempt_count >= maxAttempts (permanently stuck for relay). */
  countStuckOutboxEvents(maxAttempts: number): Promise<number>;
  /** Unpublished rows still eligible for retry (attempt_count < maxAttempts). */
  countPendingOutboxEvents(maxAttempts: number): Promise<number>;
  /** OBS-1 §2.2: created_at of the oldest of those rows, or null when none is waiting. */
  oldestPendingOutboxCreatedAt(maxAttempts: number): Promise<Date | null>;

  logTherapistAccess(entry: {
    therapistId: number;
    childId: number;
    route: string;
    method: string;
    requestId?: string;
  }): Promise<void>;

  listItemBank(domain?: string): Promise<import("@shared/assessmentSchema").ItemBankRow[]>;

  getLapStarBalance(childId: number): Promise<number>;
  recordLapStarDelta(input: { childId: number; delta: number; reason: string }): Promise<number>;

  getLapThemePreference(childId: number): Promise<{
    override: "auto" | "train_station" | "dino_dig";
    version: number;
  } | null>;

  putLapThemePreference(input: {
    childId: number;
    override: "auto" | "train_station" | "dino_dig";
    expectedVersion: number;
    actorUserId: number | null;
    actorRole: "caregiver";
  }): Promise<
    | { ok: true; version: number; changed: boolean }
    | { ok: false; error: "version_conflict"; version: number }
  >;

  countLapThemePrefAudit(childId: number): Promise<number>;

  getParentalControls(userId: number): Promise<import("@shared/schema").ParentalControlsRow | null>;
  setParentalPin(userId: number, pinHash: string): Promise<import("@shared/schema").ParentalControlsRow>;
  setParentalPinLockEnabled(
    userId: number,
    enabled: boolean,
  ): Promise<import("@shared/schema").ParentalControlsRow | null>;
  recordParentalPinFailure(
    userId: number,
  ): Promise<import("@shared/schema").ParentalControlsRow | null>;
  recordParentalPinSuccess(
    userId: number,
  ): Promise<import("@shared/schema").ParentalControlsRow | null>;
  /** PIN-1: store a new emailed reset code (hash only), replacing any earlier one; attempts restart at 0. */
  setParentalPinResetCode(
    userId: number,
    codeHash: string,
    expiresAt: Date,
  ): Promise<import("@shared/schema").ParentalControlsRow | null>;
  incrementParentalPinResetAttempts(
    userId: number,
  ): Promise<import("@shared/schema").ParentalControlsRow | null>;
  clearParentalPinResetCode(userId: number): Promise<void>;
  /**
   * PIN-1: single-use swap. Sets the new PIN, clears the code, failed attempts and lockout — only while this exact
   * code hash is still stored, unexpired at `now`, and under the attempt limit. Returns null when it no longer is.
   */
  resetParentalPinWithCode(
    userId: number,
    codeHash: string,
    newPinHash: string,
    now: Date,
  ): Promise<import("@shared/schema").ParentalControlsRow | null>;

  getChildScreenTimeUsage(
    childId: number,
    usageDate: string,
  ): Promise<import("@shared/schema").ChildScreenTimeUsageRow | null>;
  incrementChildScreenTimeUsage(
    childId: number,
    usageDate: string,
    deltaMinutes: number,
  ): Promise<import("@shared/schema").ChildScreenTimeUsageRow>;
  grantExtraScreenTimeMinutes(
    childId: number,
    usageDate: string,
    minutes: number,
  ): Promise<import("@shared/schema").ChildScreenTimeUsageRow>;

  getPlaytimeSession(childId: number): Promise<import("@shared/schema").PlaytimeSessionRow | null>;
  upsertPlaytimeSessionState(
    childId: number,
    update: import("./db/playtimeSessions").PlaytimeSessionUpdate,
  ): Promise<import("@shared/schema").PlaytimeSessionRow>;
  /** Compare-and-set: writes only if the row still has the state and startedAt the caller read
   *  (or is still absent); null when another request changed it in between. */
  updatePlaytimeSessionStateIfUnchanged(
    childId: number,
    expected: import("./db/playtimeSessions").PlaytimeSessionVersion,
    update: import("./db/playtimeSessions").PlaytimeSessionUpdate,
  ): Promise<import("@shared/schema").PlaytimeSessionRow | null>;
  /** Atomic; false when no live session, not required, or already recorded. */
  markPlaytimeRequiredActivityComplete(childId: number, subdomainId: string): Promise<boolean>;

  getChildModeLock(tokenHash: string): Promise<import("@shared/schema").ChildModeLockRow | null>;
  setChildModeLock(
    tokenHash: string,
    values: { userId: number; childId: number },
  ): Promise<import("@shared/schema").ChildModeLockRow>;
  clearChildModeLock(tokenHash: string): Promise<void>;

  getPlaytimeSettings(childId: number): Promise<import("@shared/schema").PlaytimeSettingsRow | null>;
  upsertPlaytimeSettings(
    childId: number,
    settings: import("@shared/learn-and-play/playtimeSettings").PlaytimeSettings,
  ): Promise<import("@shared/schema").PlaytimeSettingsRow>;

  recordWorldActivityIfNew(
    childId: number,
    trialId: string,
    locationId: import("@shared/learn-and-play/themeRegistry").LapThemeId,
  ): Promise<boolean>;
  getWorldActivityCountsByLocation(
    childId: number,
  ): Promise<Record<import("@shared/learn-and-play/themeRegistry").LapThemeId, number>>;
  getPlaytimeWorldVisit(
    childId: number,
  ): Promise<import("@shared/schema").PlaytimeWorldVisitRow | null>;
  setPlaytimeWorldVisit(
    childId: number,
    lastVisitedLocationId: import("@shared/learn-and-play/themeRegistry").LapThemeId | null,
  ): Promise<import("@shared/schema").PlaytimeWorldVisitRow>;

  /** AU-PLAY-05 progression. Returns true iff this item was newly earned. */
  recordWorldProgressIfNew(childId: number, itemId: string): Promise<boolean>;
  getEarnedWorldItemIds(childId: number): Promise<string[]>;
  getPlaytimeWorldCustomization(
    childId: number,
  ): Promise<import("@shared/schema").PlaytimeWorldCustomizationRow | null>;
  setPlaytimeWorldCustomizationChoice(
    childId: number,
    optionId: string,
    valueId: string,
  ): Promise<import("@shared/schema").PlaytimeWorldCustomizationRow>;
  /**
   * Caregiver-initiated reset of a child's world: clears progression, customization and the
   * last-visited pointer, and writes one audit row. Never touches trials, stars or any clinical
   * record. Rejects a missing actor — a destructive write is never anonymous.
   */
  resetPlaytimeWorld(
    childId: number,
    actorUserId: number,
  ): Promise<{ priorItemCount: number; priorCustomizationCount: number }>;
  countPlaytimeWorldResetAudit(childId: number): Promise<number>;
}

