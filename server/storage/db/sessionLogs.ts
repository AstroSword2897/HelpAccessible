import {
  sessionLogs,
  prompts,
  type InsertSessionLog,
  type InsertPrompt,
  type SessionLog,
  type Prompt,
} from "@shared/schema";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { requireDatabase } from "../helpers";
import { recordSessionLogCreate } from "../../observability/metrics";
// Domain: sessionLogs (DatabaseStorage)
export async function createSessionLog(log: InsertSessionLog): Promise<SessionLog> {
  const database = requireDatabase();
  const payload =
    log.payload && typeof log.payload === "object" && !Array.isArray(log.payload)
      ? (log.payload as Record<string, unknown>)
      : null;
  const [newLog] = await database
    .insert(sessionLogs)
    .values({
      childId: log.childId,
      eventType: log.eventType,
      details: log.details,
      isCorrect: log.isCorrect,
      responseTimeMs: log.responseTimeMs,
      payload,
      createdAtTz: log.createdAtTz ?? new Date(),
      payloadSchemaVersion: log.payloadSchemaVersion ?? 1,
    })
    .returning();
  recordSessionLogCreate(Boolean(payload));
  return newLog;
}

export async function getSessionLogs(
  childId: number,
  limitOrOptions?: number | { limit?: number; offset?: number; since?: Date; eventType?: string },
  offsetArg?: number,
): Promise<SessionLog[]> {
  const database = requireDatabase();
  const options =
    typeof limitOrOptions === "number"
      ? { limit: limitOrOptions, offset: offsetArg ?? 0 }
      : limitOrOptions;
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
  const since = options?.since;
  const eventType = options?.eventType?.trim() || null;

  const predicates = [eq(sessionLogs.childId, childId)];
  if (since) {
    predicates.push(
      sql`COALESCE(${sessionLogs.createdAtTz}, ${sessionLogs.createdAt}) >= ${since}`,
    );
  }
  if (eventType) predicates.push(eq(sessionLogs.eventType, eventType));

  return await database
    .select()
    .from(sessionLogs)
    .where(and(...predicates))
    .orderBy(
      desc(sql`COALESCE(${sessionLogs.createdAtTz}, ${sessionLogs.createdAt})`),
      desc(sessionLogs.id),
    )
    .limit(limit)
    .offset(offset);
}

export async function countSessionLogsByDay(
  childId: number,
  options: { since: Date; eventType?: string },
): Promise<Array<{ day: string; count: number }>> {
  const database = requireDatabase();
  const eventType = options.eventType?.trim() || null;
  const predicates = [eq(sessionLogs.childId, childId), gte(sessionLogs.createdAt, options.since)];
  if (eventType) predicates.push(eq(sessionLogs.eventType, eventType));

  // Use ::date for timestamp-without-time-zone columns (session_logs.created_at).
  const rows = await database
    .select({
      day: sql<string>`to_char((${sessionLogs.createdAt})::date, 'YYYY-MM-DD')`,
      count: sql<number>`count(*)::int`,
    })
    .from(sessionLogs)
    .where(and(...predicates))
    .groupBy(sql`(${sessionLogs.createdAt})::date`)
    .orderBy(sql`(${sessionLogs.createdAt})::date`);

  return rows.map((r) => ({ day: String(r.day), count: Number(r.count) || 0 }));
}

export async function getPrompts(): Promise<Prompt[]> {
  const database = requireDatabase();
  return await database.select().from(prompts).orderBy(prompts.id);
}

export async function createPrompt(prompt: InsertPrompt): Promise<Prompt> {
  const normalizedOptions = Array.from(
    prompt.options as ArrayLike<unknown>,
    (option) => String(option),
  );
  const database = requireDatabase();
  const [newPrompt] = await database
    .insert(prompts)
    .values({ ...prompt, options: normalizedOptions })
    .returning();
  return newPrompt;
}

