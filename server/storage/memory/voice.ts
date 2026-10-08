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
  VoiceUsageSummary,
  VoiceSystemSummary,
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

// Domain: voice (MemoryStorage)
/** Same contract as the DB version: null when (childId, clientEventId) was already recorded. */
export async function createVoiceUsageEvent(
  store: MemoryStorage,
  event: InsertVoiceUsageEvent,
): Promise<VoiceUsageEvent | null> {
  if (
    event.clientEventId &&
    store.voiceUsageEvents.some((e) => e.childId === event.childId && e.clientEventId === event.clientEventId)
  ) {
    return null;
  }
  const row: VoiceUsageEvent = {
    id: store.nextVoiceUsageEventId++,
    childId: event.childId,
    privacyClass: event.privacyClass ?? "behavioral",
    eventType: event.eventType,
    provider: event.provider ?? "unknown",
    uiActionId: event.uiActionId ?? null,
    latencyMs: event.latencyMs ?? null,
    failureCode: event.failureCode ?? null,
    clientEventId: event.clientEventId ?? null,
    occurredAt: event.occurredAt ?? null,
    createdAt: new Date(),
  };
  store.voiceUsageEvents.unshift(row);
  return row;
}

export async function listVoiceUsageEvents(store: MemoryStorage, 
  childId: number,
  options?: { limit?: number; offset?: number },
): Promise<VoiceUsageEvent[]> {
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
  const list = store.voiceUsageEvents.filter((event) => event.childId === childId);
  return list.slice(offset, offset + limit);
}

export async function getVoiceUsageSummary(store: MemoryStorage, childId: number, sampleEnrolled: boolean): Promise<VoiceUsageSummary> {
  const list = store.voiceUsageEvents.filter((event) => event.childId === childId);
  return summarizeVoiceUsageEvents(list, sampleEnrolled);
}

export async function createVoiceSystemEvent(store: MemoryStorage, event: InsertVoiceSystemEvent): Promise<VoiceSystemEvent> {
  const row: VoiceSystemEvent = {
    id: store.nextVoiceSystemEventId++,
    privacyClass: event.privacyClass ?? "system",
    component: event.component,
    eventType: event.eventType,
    provider: event.provider ?? "unknown",
    latencyMs: event.latencyMs ?? null,
    statusCode: event.statusCode ?? null,
    failureCode: event.failureCode ?? null,
    createdAt: new Date(),
  };
  store.voiceSystemEvents.unshift(row);
  return row;
}

export async function getVoiceSystemSummary(store: MemoryStorage): Promise<VoiceSystemSummary> {
  return summarizeVoiceSystemEvents(store.voiceSystemEvents);
}

