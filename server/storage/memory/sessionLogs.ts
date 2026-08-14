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
import { recordSessionLogCreate } from "../../observability/metrics";

// Domain: sessionLogs (MemoryStorage)
export async function createSessionLog(store: MemoryStorage, log: InsertSessionLog): Promise<SessionLog> {
  const now = new Date();
  const payload =
    log.payload && typeof log.payload === "object" && !Array.isArray(log.payload)
      ? (log.payload as Record<string, unknown>)
      : null;
  const newLog: SessionLog = {
    id: store.nextSessionLogId++,
    childId: log.childId,
    eventType: log.eventType,
    details: log.details,
    isCorrect: log.isCorrect ?? null,
    responseTimeMs: log.responseTimeMs ?? null,
    payload,
    payloadSchemaVersion: log.payloadSchemaVersion ?? 1,
    createdAt: now,
    createdAtTz: log.createdAtTz ?? now,
  };

  store.sessionLogs.unshift(newLog);
  recordSessionLogCreate(Boolean(payload));
  return newLog;
}

export async function getSessionLogs(store: MemoryStorage, 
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
  const list = store.sessionLogs.filter((log) => {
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

export async function countSessionLogsByDay(store: MemoryStorage, 
  childId: number,
  options: { since: Date; eventType?: string },
): Promise<Array<{ day: string; count: number }>> {
  const sinceMs = options.since.getTime();
  const eventType = options.eventType?.trim() || null;
  const byDay = new Map<string, number>();
  for (const log of store.sessionLogs) {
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

export async function getPrompts(store: MemoryStorage): Promise<Prompt[]> {
  return [...store.prompts].sort((a, b) => a.id - b.id);
}

export async function createPrompt(store: MemoryStorage, prompt: InsertPrompt): Promise<Prompt> {
  const normalizedOptions = Array.from(
    prompt.options as ArrayLike<unknown>,
    (option) => String(option),
  );
  const newPrompt: Prompt = {
    id: store.nextPromptId++,
    skillCategory: prompt.skillCategory,
    promptText: prompt.promptText,
    options: normalizedOptions,
    expectedResponse: prompt.expectedResponse,
    complexityLevel: prompt.complexityLevel ?? 1,
    isActive: prompt.isActive ?? true,
  };

  store.prompts.push(newPrompt);
  return newPrompt;
}

