import { eq } from "drizzle-orm";
import { db } from "../../db";
import { childModeLocks } from "@shared/schema";
import type { ChildModeLockRow } from "@shared/schema";

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

export async function getChildModeLock(tokenHash: string): Promise<ChildModeLockRow | null> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(childModeLocks)
    .where(eq(childModeLocks.tokenHash, tokenHash));
  return row ?? null;
}

export async function setChildModeLock(
  tokenHash: string,
  values: { userId: number; childId: number },
): Promise<ChildModeLockRow> {
  const database = requireDatabase();
  const now = new Date();
  const [row] = await database
    .insert(childModeLocks)
    .values({ tokenHash, userId: values.userId, childId: values.childId, enteredAt: now })
    .onConflictDoUpdate({
      target: childModeLocks.tokenHash,
      set: { userId: values.userId, childId: values.childId, enteredAt: now },
    })
    .returning();
  return row;
}

export async function clearChildModeLock(tokenHash: string): Promise<void> {
  const database = requireDatabase();
  await database.delete(childModeLocks).where(eq(childModeLocks.tokenHash, tokenHash));
}
