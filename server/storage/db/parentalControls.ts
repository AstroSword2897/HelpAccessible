import { and, eq, gt, lt, sql } from "drizzle-orm";
import { db } from "../../db";
import { parentalControls, childScreenTimeUsage } from "@shared/schema";
import {
  PARENTAL_PIN_LOCKOUT_MS,
  PARENTAL_PIN_MAX_FAILED_ATTEMPTS,
  PARENTAL_PIN_RESET_CODE_MAX_ATTEMPTS,
} from "@shared/parentalControls";
import type { ParentalControlsRow, ChildScreenTimeUsageRow } from "@shared/schema";

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

export async function getParentalControls(userId: number): Promise<ParentalControlsRow | null> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(parentalControls)
    .where(eq(parentalControls.userId, userId));
  return row ?? null;
}

export async function setParentalPin(userId: number, pinHash: string): Promise<ParentalControlsRow> {
  const database = requireDatabase();
  const now = new Date();
  const [row] = await database
    .insert(parentalControls)
    .values({ userId, pinHash, updatedAt: now })
    .onConflictDoUpdate({
      target: parentalControls.userId,
      // PIN-1: any new PIN makes an outstanding emailed reset code useless.
      set: {
        pinHash,
        failedAttempts: 0,
        lockedUntil: null,
        pinResetCodeHash: null,
        pinResetExpiresAt: null,
        pinResetAttempts: 0,
        updatedAt: now,
      },
    })
    .returning();
  return row;
}

export async function setParentalPinLockEnabled(
  userId: number,
  enabled: boolean,
): Promise<ParentalControlsRow | null> {
  const database = requireDatabase();
  const [row] = await database
    .update(parentalControls)
    .set({ pinLockEnabled: enabled, updatedAt: new Date() })
    .where(eq(parentalControls.userId, userId))
    .returning();
  return row ?? null;
}

export async function recordParentalPinFailure(userId: number): Promise<ParentalControlsRow | null> {
  const database = requireDatabase();
  const now = new Date();
  const [row] = await database
    .update(parentalControls)
    .set({
      failedAttempts: sql`${parentalControls.failedAttempts} + 1`,
      lockedUntil: sql`CASE WHEN ${parentalControls.failedAttempts} + 1 >= ${PARENTAL_PIN_MAX_FAILED_ATTEMPTS}
        THEN ${new Date(now.getTime() + PARENTAL_PIN_LOCKOUT_MS)}
        ELSE ${parentalControls.lockedUntil} END`,
      updatedAt: now,
    })
    .where(eq(parentalControls.userId, userId))
    .returning();
  return row ?? null;
}

export async function recordParentalPinSuccess(userId: number): Promise<ParentalControlsRow | null> {
  const database = requireDatabase();
  const [row] = await database
    .update(parentalControls)
    .set({ failedAttempts: 0, lockedUntil: null, updatedAt: new Date() })
    .where(eq(parentalControls.userId, userId))
    .returning();
  return row ?? null;
}

export async function setParentalPinResetCode(
  userId: number,
  codeHash: string,
  expiresAt: Date,
): Promise<ParentalControlsRow | null> {
  const database = requireDatabase();
  const [row] = await database
    .update(parentalControls)
    .set({ pinResetCodeHash: codeHash, pinResetExpiresAt: expiresAt, pinResetAttempts: 0, updatedAt: new Date() })
    .where(eq(parentalControls.userId, userId))
    .returning();
  return row ?? null;
}

export async function incrementParentalPinResetAttempts(userId: number): Promise<ParentalControlsRow | null> {
  const database = requireDatabase();
  const [row] = await database
    .update(parentalControls)
    .set({
      pinResetAttempts: sql`LEAST(${parentalControls.pinResetAttempts} + 1, 20)`,
      updatedAt: new Date(),
    })
    .where(and(eq(parentalControls.userId, userId), sql`${parentalControls.pinResetCodeHash} IS NOT NULL`))
    .returning();
  return row ?? null;
}

export async function clearParentalPinResetCode(userId: number): Promise<void> {
  const database = requireDatabase();
  await database
    .update(parentalControls)
    .set({ pinResetCodeHash: null, pinResetExpiresAt: null, pinResetAttempts: 0, updatedAt: new Date() })
    .where(eq(parentalControls.userId, userId));
}

/** PIN-1: one UPDATE, so two requests with the same code can't both succeed. */
export async function resetParentalPinWithCode(
  userId: number,
  codeHash: string,
  newPinHash: string,
  now: Date,
): Promise<ParentalControlsRow | null> {
  const database = requireDatabase();
  const [row] = await database
    .update(parentalControls)
    .set({
      pinHash: newPinHash,
      failedAttempts: 0,
      lockedUntil: null,
      pinResetCodeHash: null,
      pinResetExpiresAt: null,
      pinResetAttempts: 0,
      updatedAt: now,
    })
    .where(
      and(
        eq(parentalControls.userId, userId),
        eq(parentalControls.pinResetCodeHash, codeHash),
        gt(parentalControls.pinResetExpiresAt, now),
        lt(parentalControls.pinResetAttempts, PARENTAL_PIN_RESET_CODE_MAX_ATTEMPTS),
      ),
    )
    .returning();
  return row ?? null;
}

export async function getChildScreenTimeUsage(
  childId: number,
  usageDate: string,
): Promise<ChildScreenTimeUsageRow | null> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(childScreenTimeUsage)
    .where(and(eq(childScreenTimeUsage.childId, childId), eq(childScreenTimeUsage.usageDate, usageDate)));
  return row ?? null;
}

export async function incrementChildScreenTimeUsage(
  childId: number,
  usageDate: string,
  deltaMinutes: number,
): Promise<ChildScreenTimeUsageRow> {
  const database = requireDatabase();
  const now = new Date();
  const [row] = await database
    .insert(childScreenTimeUsage)
    .values({ childId, usageDate, activeMinutes: deltaMinutes, updatedAt: now })
    .onConflictDoUpdate({
      target: [childScreenTimeUsage.childId, childScreenTimeUsage.usageDate],
      set: {
        activeMinutes: sql`${childScreenTimeUsage.activeMinutes} + ${deltaMinutes}`,
        updatedAt: now,
      },
    })
    .returning();
  return row;
}

export async function grantExtraScreenTimeMinutes(
  childId: number,
  usageDate: string,
  minutes: number,
): Promise<ChildScreenTimeUsageRow> {
  const database = requireDatabase();
  const now = new Date();
  const freshOverride = new Date(now.getTime() + minutes * 60_000);
  const [row] = await database
    .insert(childScreenTimeUsage)
    .values({ childId, usageDate, extraMinutesGranted: minutes, overrideUntil: freshOverride, updatedAt: now })
    .onConflictDoUpdate({
      target: [childScreenTimeUsage.childId, childScreenTimeUsage.usageDate],
      set: {
        extraMinutesGranted: sql`${childScreenTimeUsage.extraMinutesGranted} + ${minutes}`,
        // Extend a still-running override; otherwise start a fresh one from now.
        overrideUntil: sql`GREATEST(COALESCE(${childScreenTimeUsage.overrideUntil}, ${now}), ${now}) + make_interval(mins => ${minutes})`,
        updatedAt: now,
      },
    })
    .returning();
  return row;
}
