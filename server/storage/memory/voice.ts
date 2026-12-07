import type {
  InsertVoiceSystemEvent,
  InsertVoiceUsageEvent,
  VoiceSystemEvent,
  VoiceUsageEvent,
  VoiceUsageSummary,
  VoiceSystemSummary,
} from "@shared/schema";
import { summarizeVoiceUsageEvents, summarizeVoiceSystemEvents } from "../helpers";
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

