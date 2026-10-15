import { eq, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  playtimeWorldCustomization,
  playtimeWorldProgress,
  playtimeWorldResetAudit,
  playtimeWorldVisit,
} from "@shared/schema";
import type { PlaytimeWorldCustomizationRow } from "@shared/schema";

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

/** Returns true iff a new row was inserted (false when (childId, itemId) already existed). */
export async function recordWorldProgressIfNew(childId: number, itemId: string): Promise<boolean> {
  const database = requireDatabase();
  const inserted = await database
    .insert(playtimeWorldProgress)
    .values({ childId, itemId })
    .onConflictDoNothing({
      target: [playtimeWorldProgress.childId, playtimeWorldProgress.itemId],
    })
    .returning({ id: playtimeWorldProgress.id });
  return inserted.length > 0;
}

export async function getEarnedWorldItemIds(childId: number): Promise<string[]> {
  const database = requireDatabase();
  const rows = await database
    .select({ itemId: playtimeWorldProgress.itemId })
    .from(playtimeWorldProgress)
    .where(eq(playtimeWorldProgress.childId, childId));
  return rows.map((row) => row.itemId);
}

export async function getPlaytimeWorldCustomization(
  childId: number,
): Promise<PlaytimeWorldCustomizationRow | null> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(playtimeWorldCustomization)
    .where(eq(playtimeWorldCustomization.childId, childId));
  return row ?? null;
}

export async function setPlaytimeWorldCustomizationChoice(
  childId: number,
  optionId: string,
  valueId: string,
): Promise<PlaytimeWorldCustomizationRow> {
  const database = requireDatabase();
  const now = new Date();
  // Merge server-side rather than read-modify-write, so two quick taps can't lose a choice.
  const [row] = await database
    .insert(playtimeWorldCustomization)
    .values({ childId, choicesJson: { [optionId]: valueId }, updatedAt: now })
    .onConflictDoUpdate({
      target: playtimeWorldCustomization.childId,
      set: {
        choicesJson: sql`${playtimeWorldCustomization.choicesJson} || ${JSON.stringify({
          [optionId]: valueId,
        })}::jsonb`,
        updatedAt: now,
      },
    })
    .returning();
  return row;
}

/**
 * Deletes and audit happen in one transaction: either the world is cleared and the reset is on
 * the record, or neither. Refuses a missing actor — a destructive write is never anonymous.
 */
export async function resetPlaytimeWorld(
  childId: number,
  actorUserId: number,
): Promise<{ priorItemCount: number; priorCustomizationCount: number }> {
  if (!actorUserId) {
    throw new Error("playtime_world_reset_actor_required");
  }
  const database = requireDatabase();

  return database.transaction(async (tx) => {
    const removedItems = await tx
      .delete(playtimeWorldProgress)
      .where(eq(playtimeWorldProgress.childId, childId))
      .returning({ id: playtimeWorldProgress.id });

    const removedCustomization = await tx
      .delete(playtimeWorldCustomization)
      .where(eq(playtimeWorldCustomization.childId, childId))
      .returning({ choicesJson: playtimeWorldCustomization.choicesJson });

    await tx.delete(playtimeWorldVisit).where(eq(playtimeWorldVisit.childId, childId));

    const priorItemCount = removedItems.length;
    const priorCustomizationCount = removedCustomization[0]
      ? Object.keys(removedCustomization[0].choicesJson ?? {}).length
      : 0;

    await tx.insert(playtimeWorldResetAudit).values({
      childId,
      actorUserId,
      priorItemCount,
      priorCustomizationCount,
    });

    return { priorItemCount, priorCustomizationCount };
  });
}

export async function countPlaytimeWorldResetAudit(childId: number): Promise<number> {
  const database = requireDatabase();
  const [row] = await database
    .select({ count: sql<number>`COUNT(*)` })
    .from(playtimeWorldResetAudit)
    .where(eq(playtimeWorldResetAudit.childId, childId));
  return Number(row?.count ?? 0);
}
