import {
  voiceSystemEvents,
  voiceUsageEvents,
  type InsertVoiceSystemEvent,
  type InsertVoiceUsageEvent,
  type VoiceSystemEvent,
  type VoiceUsageEvent,
  type VoiceSystemSummary,
  type VoiceUsageSummary,
} from "@shared/schema";
import { desc, eq, sql } from "drizzle-orm";
import { requireDatabase, summarizeVoiceUsageEvents, summarizeVoiceSystemEvents } from "../helpers";
// Domain: voice (DatabaseStorage)
/**
 * Returns null only when a row with the same (child_id, client_event_id) already exists: the
 * conflict target is exactly the partial unique index from migration 072, so any other conflict
 * still raises. Rows without a clientEventId never conflict and are always inserted.
 */
export async function createVoiceUsageEvent(event: InsertVoiceUsageEvent): Promise<VoiceUsageEvent | null> {
  const database = requireDatabase();
  const [row] = await database
    .insert(voiceUsageEvents)
    .values(event)
    .onConflictDoNothing({
      target: [voiceUsageEvents.childId, voiceUsageEvents.clientEventId],
      where: sql`${voiceUsageEvents.clientEventId} IS NOT NULL`,
    })
    .returning();
  return row ?? null;
}

export async function listVoiceUsageEvents(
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

export async function getVoiceUsageSummary(childId: number, sampleEnrolled: boolean): Promise<VoiceUsageSummary> {
  const database = requireDatabase();
  const rows = await database
    .select()
    .from(voiceUsageEvents)
    .where(eq(voiceUsageEvents.childId, childId));
  return summarizeVoiceUsageEvents(rows, sampleEnrolled);
}

export async function createVoiceSystemEvent(event: InsertVoiceSystemEvent): Promise<VoiceSystemEvent> {
  const database = requireDatabase();
  const [row] = await database.insert(voiceSystemEvents).values(event).returning();
  return row;
}

export async function getVoiceSystemSummary(): Promise<VoiceSystemSummary> {
  const database = requireDatabase();
  const rows = await database.select().from(voiceSystemEvents);
  return summarizeVoiceSystemEvents(rows);
}

