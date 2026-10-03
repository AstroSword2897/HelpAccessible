import { eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { playtimeWorldActivityLedger, playtimeWorldVisit } from "@shared/schema";
import type { LapThemeId } from "@shared/learn-and-play/themeRegistry";
import type { PlaytimeWorldVisitRow } from "@shared/schema";

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

/** Returns true iff a new row was inserted (false when (childId, trialId) already existed). */
export async function recordWorldActivityIfNew(
  childId: number,
  trialId: string,
  locationId: LapThemeId,
): Promise<boolean> {
  const database = requireDatabase();
  const inserted = await database
    .insert(playtimeWorldActivityLedger)
    .values({ childId, trialId, locationId })
    .onConflictDoNothing({
      target: [playtimeWorldActivityLedger.childId, playtimeWorldActivityLedger.trialId],
    })
    .returning({ id: playtimeWorldActivityLedger.id });
  return inserted.length > 0;
}

export async function getWorldActivityCountsByLocation(
  childId: number,
): Promise<Record<LapThemeId, number>> {
  const database = requireDatabase();
  const rows = await database
    .select({
      locationId: playtimeWorldActivityLedger.locationId,
      count: sql<number>`COUNT(*)`,
    })
    .from(playtimeWorldActivityLedger)
    .where(eq(playtimeWorldActivityLedger.childId, childId))
    .groupBy(playtimeWorldActivityLedger.locationId);
  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.locationId] = Number(row.count);
  }
  return counts as Record<LapThemeId, number>;
}

export async function getPlaytimeWorldVisit(childId: number): Promise<PlaytimeWorldVisitRow | null> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(playtimeWorldVisit)
    .where(eq(playtimeWorldVisit.childId, childId));
  return row ?? null;
}

export async function setPlaytimeWorldVisit(
  childId: number,
  lastVisitedLocationId: LapThemeId | null,
): Promise<PlaytimeWorldVisitRow> {
  const database = requireDatabase();
  const now = new Date();
  const [row] = await database
    .insert(playtimeWorldVisit)
    .values({ childId, lastVisitedLocationId, updatedAt: now })
    .onConflictDoUpdate({
      target: playtimeWorldVisit.childId,
      set: { lastVisitedLocationId, updatedAt: now },
    })
    .returning();
  return row;
}
