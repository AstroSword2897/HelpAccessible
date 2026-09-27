import { desc, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { lapStarLedger } from "@shared/schema";
import { classifyLapStarQueryError } from "./lapStarErrors";

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

export async function getLapStarBalance(childId: number): Promise<number> {
  const database = requireDatabase();
  try {
    const [row] = await database
      .select({ total: sql<number>`COALESCE(SUM(${lapStarLedger.delta}), 0)` })
      .from(lapStarLedger)
      .where(eq(lapStarLedger.childId, childId));
    return Number(row?.total ?? 0);
  } catch (err) {
    throw classifyLapStarQueryError(err);
  }
}

export async function recordLapStarDelta(input: {
  childId: number;
  delta: number;
  reason: string;
}): Promise<number> {
  const database = requireDatabase();
  await database.insert(lapStarLedger).values({
    childId: input.childId,
    delta: input.delta,
    reason: input.reason,
  });
  return getLapStarBalance(input.childId);
}

export async function listLapStarLedger(childId: number, limit = 20) {
  const database = requireDatabase();
  return database
    .select()
    .from(lapStarLedger)
    .where(eq(lapStarLedger.childId, childId))
    .orderBy(desc(lapStarLedger.occurredAt))
    .limit(limit);
}
