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
import { recordOutboxInsertDuration } from "../../observability/metrics";

// Domain: outbox (MemoryStorage)

export function toOutboxRow(store: MemoryStorage, insert: InsertOutboxEvent): OutboxEvent {
  if (store.outboxEventsList.some((r) => r.eventId === insert.eventId)) {
    throw new Error(`duplicate outbox event_id: ${insert.eventId}`);
  }
  const row: OutboxEvent = {
    id: store.nextOutboxEventId++,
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

export async function insertOutboxEvent(store: MemoryStorage, row: InsertOutboxEvent): Promise<OutboxEvent> {
  const started = Date.now();
  try {
    const created = toOutboxRow(store, row);
    store.outboxEventsList.push(created);
    return created;
  } finally {
    recordOutboxInsertDuration(Date.now() - started);
  }
}

export async function claimUnpublishedOutboxEvents(store: MemoryStorage, opts: {
  limit: number;
  maxAttempts: number;
}): Promise<OutboxEvent[]> {
  const leaseMs = outboxClaimLeaseMs();
  const now = Date.now();
  const candidates = store.outboxEventsList
    .filter((r) => {
      if (r.publishedAt != null) return false;
      if (r.attemptCount >= opts.maxAttempts) return false;
      if (store.outboxLockedIds.has(r.id)) return false;
      if (r.claimedAt != null && now - new Date(r.claimedAt).getTime() < leaseMs) return false;
      return true;
    })
    .sort((a, b) => a.id - b.id)
    .slice(0, opts.limit);
  const claimedAt = new Date();
  for (const r of candidates) {
    store.outboxLockedIds.add(r.id);
    r.claimedAt = claimedAt;
  }
  return candidates.map((r) => ({ ...r }));
}

export async function markOutboxPublished(store: MemoryStorage, ids: number[], publishedAt: Date): Promise<void> {
  for (const id of ids) {
    const row = store.outboxEventsList.find((r) => r.id === id);
    if (row) {
      row.publishedAt = publishedAt;
      row.claimedAt = null;
    }
    store.outboxLockedIds.delete(id);
  }
}

export async function recordOutboxPublishFailure(store: MemoryStorage, id: number, error: string): Promise<void> {
  const row = store.outboxEventsList.find((r) => r.id === id);
  if (row) {
    row.attemptCount += 1;
    row.lastError = error.slice(0, 2000);
    row.claimedAt = null;
  }
  store.outboxLockedIds.delete(id);
}

export async function processUnpublishedOutboxBatch(store: MemoryStorage, 
  opts: { limit: number; maxAttempts: number },
  handler: (row: OutboxEvent) => Promise<"published" | "failed">,
): Promise<{ published: number; failed: number }> {
  const rows = await store.claimUnpublishedOutboxEvents(opts);
  let published = 0;
  let failed = 0;
  const now = new Date();

  for (const row of rows) {
    try {
      const result = await handler(row);
      if (result === "published") {
        await store.markOutboxPublished([row.id], now);
        published += 1;
      } else {
        await store.recordOutboxPublishFailure(row.id, "handler returned failed");
        failed += 1;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await store.recordOutboxPublishFailure(row.id, message);
      failed += 1;
    }
  }

  return { published, failed };
}

export async function countStuckOutboxEvents(store: MemoryStorage, maxAttempts: number): Promise<number> {
  return store.outboxEventsList.filter(
    (r) => r.publishedAt == null && r.attemptCount >= maxAttempts,
  ).length;
}

export async function countPendingOutboxEvents(store: MemoryStorage, maxAttempts: number): Promise<number> {
  return store.outboxEventsList.filter(
    (r) => r.publishedAt == null && r.attemptCount < maxAttempts,
  ).length;
}

export async function oldestPendingOutboxCreatedAt(store: MemoryStorage, maxAttempts: number): Promise<Date | null> {
  const waiting = store.outboxEventsList
    .filter((r) => r.publishedAt == null && r.attemptCount < maxAttempts)
    .map((r) => new Date(r.createdAt).getTime());
  return waiting.length > 0 ? new Date(Math.min(...waiting)) : null;
}

