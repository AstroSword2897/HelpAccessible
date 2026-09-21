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
  // #region agent log
  fetch('http://127.0.0.1:7782/ingest/acd4639f-7e30-43ab-8293-490704ef7357',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'26eb48'},body:JSON.stringify({sessionId:'26eb48',runId:'post-fix',hypothesisId:'C',location:'db/lapStars.ts:getLapStarBalance',message:'SUM lap_star_ledger.delta for child',data:{childId,hasDb:Boolean(database),table:'lap_star_ledger'},timestamp:Date.now()})}).catch(()=>{});
  // #endregion
  try {
    const [row] = await database
      .select({ total: sql<number>`COALESCE(SUM(${lapStarLedger.delta}), 0)` })
      .from(lapStarLedger)
      .where(eq(lapStarLedger.childId, childId));
    const total = Number(row?.total ?? 0);
    // #region agent log
    fetch('http://127.0.0.1:7782/ingest/acd4639f-7e30-43ab-8293-490704ef7357',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'26eb48'},body:JSON.stringify({sessionId:'26eb48',runId:'post-fix',hypothesisId:'D',location:'db/lapStars.ts:getLapStarBalance',message:'star balance SUM succeeded',data:{childId,total,rawType:typeof row?.total,finite:Number.isFinite(total)},timestamp:Date.now()})}).catch(()=>{});
    // #endregion
    return total;
  } catch (err) {
    const classified = classifyLapStarQueryError(err);
    // #region agent log
    fetch('http://127.0.0.1:7782/ingest/acd4639f-7e30-43ab-8293-490704ef7357',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'26eb48'},body:JSON.stringify({sessionId:'26eb48',runId:'post-fix',hypothesisId:'A',location:'db/lapStars.ts:getLapStarBalance',message:'star balance SUM failed',data:{childId,failureKind:classified.kind,pgCode:classified.pgCode ?? null,errMsg:classified.message.slice(0,400)},timestamp:Date.now()})}).catch(()=>{});
    // #endregion
    throw classified;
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
