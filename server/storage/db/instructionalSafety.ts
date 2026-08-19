import { desc, eq } from "drizzle-orm";
import { db } from "../../db";
import {
  instructionalDecisions,
  instructionalReviewQueue,
} from "@shared/schema";
import type { InstructionalSafetyDecision } from "@shared/instructional-safety";
import type {
  InstructionalReviewQueueKind,
  InstructionalReviewQueueRow,
  InstructionalReviewQueueStatus,
} from "@shared/instructional-safety";

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

export async function insertInstructionalDecision(row: {
  childId: number;
  decision: InstructionalSafetyDecision;
}): Promise<{ id: number; childId: number; decision: InstructionalSafetyDecision; createdAt: Date }> {
  const database = requireDatabase();
  const [created] = await database
    .insert(instructionalDecisions)
    .values({
      childId: row.childId,
      decision: row.decision,
    })
    .returning();
  return {
    id: created.id,
    childId: created.childId,
    decision: created.decision,
    createdAt: created.createdAt,
  };
}

export async function listInstructionalDecisions(
  childId: number,
  options?: { limit?: number; offset?: number },
): Promise<Array<{ id: number; childId: number; decision: InstructionalSafetyDecision; createdAt: Date }>> {
  const database = requireDatabase();
  const rows = await database
    .select()
    .from(instructionalDecisions)
    .where(eq(instructionalDecisions.childId, childId))
    .orderBy(desc(instructionalDecisions.createdAt))
    .limit(options?.limit ?? 50)
    .offset(options?.offset ?? 0);
  return rows.map((row) => ({
    id: row.id,
    childId: row.childId,
    decision: row.decision,
    createdAt: row.createdAt,
  }));
}

function toQueueRow(row: typeof instructionalReviewQueue.$inferSelect): InstructionalReviewQueueRow {
  return {
    id: row.id,
    childId: row.childId,
    kind: row.kind as InstructionalReviewQueueKind,
    payload: row.payload,
    status: row.status as InstructionalReviewQueueStatus,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function insertInstructionalReviewQueueItem(row: {
  childId: number;
  kind: InstructionalReviewQueueKind;
  payload: Record<string, unknown>;
  status?: InstructionalReviewQueueStatus;
}): Promise<InstructionalReviewQueueRow> {
  const database = requireDatabase();
  const [created] = await database
    .insert(instructionalReviewQueue)
    .values({
      childId: row.childId,
      kind: row.kind,
      payload: row.payload,
      status: row.status ?? "open",
    })
    .returning();
  return toQueueRow(created);
}

export async function listInstructionalReviewQueue(
  childId: number,
  options?: { status?: InstructionalReviewQueueStatus },
): Promise<InstructionalReviewQueueRow[]> {
  const database = requireDatabase();
  const rows = await database
    .select()
    .from(instructionalReviewQueue)
    .where(eq(instructionalReviewQueue.childId, childId))
    .orderBy(desc(instructionalReviewQueue.createdAt));
  return rows
    .map(toQueueRow)
    .filter((row) => options?.status == null || row.status === options.status);
}

export async function getInstructionalReviewQueueItem(
  id: number,
): Promise<InstructionalReviewQueueRow | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(instructionalReviewQueue)
    .where(eq(instructionalReviewQueue.id, id))
    .limit(1);
  return row ? toQueueRow(row) : undefined;
}

export async function decideInstructionalReviewQueueItem(args: {
  id: number;
  status: InstructionalReviewQueueStatus;
  decidedBy: string;
  note?: string;
}): Promise<InstructionalReviewQueueRow | undefined> {
  const database = requireDatabase();
  const [updated] = await database
    .update(instructionalReviewQueue)
    .set({
      status: args.status,
      decidedBy: args.decidedBy,
      decidedAt: new Date(),
      note: args.note ?? null,
    })
    .where(eq(instructionalReviewQueue.id, args.id))
    .returning();
  return updated ? toQueueRow(updated) : undefined;
}
