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
  LearnerProfileRow,
  InsertLearnerProfile,
  SkillTargetRow,
  SkillSessionLogRow,
  AssessmentDomainScores,
} from "@shared/schema";
import { normalizeTagsForStorage } from "@shared/behavior/normalize";
import type { CarePlanPatchItem } from "@shared/behavior/carePlanPatch";
import { hashToken } from "../../security/token";
import type { AdaptiveAuditEntry, AdaptiveStateSnapshot } from "@shared/adaptive/snapshots";
import {
  buildBehaviorCreatedOutbox,
  buildCommunicationTapOutbox,
  buildCrisisFiredOutbox,
} from "../../events/outboxEnvelopes";
import type { IStorage } from "../types";
import { outboxClaimLeaseMs, summarizeVoiceUsageEvents, summarizeVoiceSystemEvents } from "../helpers";
import type { MemoryStorage } from "../MemoryStorage";

// Domain: assessment (MemoryStorage)
export async function getLatestSkillAssessment(store: MemoryStorage, childId: number): Promise<SkillAssessment | undefined> {
  const list = store.skillAssessments
    .filter((a) => a.childId === childId)
    .sort(
      (a, b) =>
        new Date(b.completedAt ?? 0).getTime() - new Date(a.completedAt ?? 0).getTime(),
    );
  return list[0];
}

export async function updateLatestSkillAssessmentAiSummary(store: MemoryStorage, childId: number, aiSummary: string): Promise<SkillAssessment | undefined> {
  const list = store.skillAssessments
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

export async function createSkillAssessment(store: MemoryStorage, assessment: InsertSkillAssessment): Promise<SkillAssessment> {
  const newAssessment: SkillAssessment = {
    id: store.nextSkillAssessmentId++,
    childId: assessment.childId,
    domainScores: assessment.domainScores as AssessmentDomainScores,
    supportLevel: assessment.supportLevel,
    recommendedComplexity: assessment.recommendedComplexity ?? 1,
    freeResponseData: assessment.freeResponseData ?? null,
    aiSummary: assessment.aiSummary ?? null,
    completedAt: new Date(),
  };
  store.skillAssessments.push(newAssessment);
  return newAssessment;
}

