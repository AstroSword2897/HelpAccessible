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
  type CommunicationBoardSettings,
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
import { voiceEnrollments } from "@shared/voiceSchema";
import { buildVoiceEnrollmentSnapshot } from "./voiceEnrollment";
import {
  isVoiceSchemaDualWriteEnabled,
  withVoiceShadow,
} from "./voiceDualWrite";
// Domain: children (DatabaseStorage)
export async function getChildProfile(id: number): Promise<ChildProfile | undefined> {
  const database = requireDatabase();
  const [profile] = await database
    .select()
    .from(childProfiles)
    .where(eq(childProfiles.id, id));
  return profile;
}

export async function updateChildProfile(id: number, updates: UpdateChildProfileRequest): Promise<ChildProfile | undefined> {
  const database = requireDatabase();
  /** drizzle-zod infers jsonb nested fields as `unknown`; column type is CommunicationBoardSettings */
  if (!isVoiceSchemaDualWriteEnabled()) {
    const [profile] = await database
      .update(childProfiles)
      .set(updates as Partial<ChildProfile>)
      .where(eq(childProfiles.id, id))
      .returning();
    return profile;
  }

  return database.transaction(async (tx) => {
    const [profile] = await tx
      .update(childProfiles)
      .set(updates as Partial<ChildProfile>)
      .where(eq(childProfiles.id, id))
      .returning();
    if (!profile) return undefined;

    const enrollment = buildVoiceEnrollmentSnapshot(
      profile.id,
      profile.communicationBoard,
    );
    if (!enrollment) {
      await withVoiceShadow("enrollments", "delete", async () => {
        await tx
          .delete(voiceEnrollments)
          .where(eq(voiceEnrollments.childId, profile.id));
      });
      return profile;
    }

    await withVoiceShadow("enrollments", "update", async () => {
      await tx
        .insert(voiceEnrollments)
        .values(enrollment)
        .onConflictDoUpdate({
          target: voiceEnrollments.childId,
          set: {
            caregiverConsentAt: enrollment.caregiverConsentAt,
            enrollmentStatus: enrollment.enrollmentStatus,
            referenceAudioUrl: enrollment.referenceAudioUrl,
            ttsMode: enrollment.ttsMode,
            enrollmentId: enrollment.enrollmentId,
            enrollmentClipCount: enrollment.enrollmentClipCount,
            defaultTone: enrollment.defaultTone,
            updatedAt: new Date(),
          },
        });
    });
    return profile;
  });
}

export async function createChildProfile(profile: InsertChildProfile): Promise<ChildProfile> {
  const database = requireDatabase();
  const values = {
    ...profile,
    userId: profile.userId ?? null,
    communicationBoard: (profile.communicationBoard ?? { icons: {} }) as CommunicationBoardSettings,
  };
  if (!isVoiceSchemaDualWriteEnabled()) {
    const [newProfile] = await database
      .insert(childProfiles)
      .values(values)
      .returning();
    return newProfile;
  }

  return database.transaction(async (tx) => {
    const [newProfile] = await tx
      .insert(childProfiles)
      .values(values)
      .returning();
    const enrollment = buildVoiceEnrollmentSnapshot(
      newProfile.id,
      newProfile.communicationBoard,
    );
    if (enrollment) {
      await withVoiceShadow("enrollments", "insert", async () => {
        await tx.insert(voiceEnrollments).values(enrollment);
      });
    }
    return newProfile;
  });
}

export async function getChildProfilesByUserId(userId: number): Promise<ChildProfile[]> {
  const database = requireDatabase();
  return await database.select().from(childProfiles).where(eq(childProfiles.userId, userId));
}
