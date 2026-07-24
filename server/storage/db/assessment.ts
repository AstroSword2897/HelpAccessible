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
  type AssessmentDomainScores,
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
// Domain: assessment (DatabaseStorage)
export async function getLatestSkillAssessment(childId: number): Promise<SkillAssessment | undefined> {
  const database = requireDatabase();
  const [latest] = await database
    .select()
    .from(skillAssessments)
    .where(eq(skillAssessments.childId, childId))
    .orderBy(desc(skillAssessments.completedAt), desc(skillAssessments.id))
    .limit(1);
  return latest;
}

export async function updateLatestSkillAssessmentAiSummary(childId: number, aiSummary: string): Promise<SkillAssessment | undefined> {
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

export async function createSkillAssessment(assessment: InsertSkillAssessment): Promise<SkillAssessment> {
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

