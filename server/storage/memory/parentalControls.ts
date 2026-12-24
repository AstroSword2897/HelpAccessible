import type { ParentalControlsRow, ChildScreenTimeUsageRow } from "@shared/schema";
import {
  PARENTAL_PIN_LOCKOUT_MS,
  PARENTAL_PIN_MAX_FAILED_ATTEMPTS,
  PARENTAL_PIN_RESET_CODE_MAX_ATTEMPTS,
} from "@shared/parentalControls";
import type { MemoryStorage } from "../MemoryStorage";

export async function getParentalControls(
  store: MemoryStorage,
  userId: number,
): Promise<ParentalControlsRow | null> {
  return store.parentalControls.find((r) => r.userId === userId) ?? null;
}

export async function setParentalPin(
  store: MemoryStorage,
  userId: number,
  pinHash: string,
): Promise<ParentalControlsRow> {
  const existing = store.parentalControls.find((r) => r.userId === userId);
  if (existing) {
    existing.pinHash = pinHash;
    existing.failedAttempts = 0;
    existing.lockedUntil = null;
    // PIN-1: any new PIN makes an outstanding emailed reset code useless.
    existing.pinResetCodeHash = null;
    existing.pinResetExpiresAt = null;
    existing.pinResetAttempts = 0;
    existing.updatedAt = new Date();
    return existing;
  }
  const row: ParentalControlsRow = {
    id: store.nextParentalControlsId++,
    userId,
    pinHash,
    pinLockEnabled: false,
    failedAttempts: 0,
    lockedUntil: null,
    pinResetCodeHash: null,
    pinResetExpiresAt: null,
    pinResetAttempts: 0,
    updatedAt: new Date(),
  };
  store.parentalControls.push(row);
  return row;
}

export async function setParentalPinLockEnabled(
  store: MemoryStorage,
  userId: number,
  enabled: boolean,
): Promise<ParentalControlsRow | null> {
  const row = store.parentalControls.find((r) => r.userId === userId);
  if (!row) return null;
  row.pinLockEnabled = enabled;
  row.updatedAt = new Date();
  return row;
}

export async function recordParentalPinFailure(
  store: MemoryStorage,
  userId: number,
): Promise<ParentalControlsRow | null> {
  const row = store.parentalControls.find((r) => r.userId === userId);
  if (!row) return null;
  row.failedAttempts += 1;
  if (row.failedAttempts >= PARENTAL_PIN_MAX_FAILED_ATTEMPTS) {
    row.lockedUntil = new Date(Date.now() + PARENTAL_PIN_LOCKOUT_MS);
  }
  row.updatedAt = new Date();
  return row;
}

export async function recordParentalPinSuccess(
  store: MemoryStorage,
  userId: number,
): Promise<ParentalControlsRow | null> {
  const row = store.parentalControls.find((r) => r.userId === userId);
  if (!row) return null;
  row.failedAttempts = 0;
  row.lockedUntil = null;
  row.updatedAt = new Date();
  return row;
}

export async function setParentalPinResetCode(
  store: MemoryStorage,
  userId: number,
  codeHash: string,
  expiresAt: Date,
): Promise<ParentalControlsRow | null> {
  const row = store.parentalControls.find((r) => r.userId === userId);
  if (!row) return null;
  row.pinResetCodeHash = codeHash;
  row.pinResetExpiresAt = expiresAt;
  row.pinResetAttempts = 0;
  row.updatedAt = new Date();
  return row;
}

export async function incrementParentalPinResetAttempts(
  store: MemoryStorage,
  userId: number,
): Promise<ParentalControlsRow | null> {
  const row = store.parentalControls.find((r) => r.userId === userId);
  if (!row || !row.pinResetCodeHash) return null;
  row.pinResetAttempts = Math.min(20, row.pinResetAttempts + 1);
  row.updatedAt = new Date();
  return row;
}

export async function clearParentalPinResetCode(store: MemoryStorage, userId: number): Promise<void> {
  const row = store.parentalControls.find((r) => r.userId === userId);
  if (!row) return;
  row.pinResetCodeHash = null;
  row.pinResetExpiresAt = null;
  row.pinResetAttempts = 0;
  row.updatedAt = new Date();
}

export async function resetParentalPinWithCode(
  store: MemoryStorage,
  userId: number,
  codeHash: string,
  newPinHash: string,
  now: Date,
): Promise<ParentalControlsRow | null> {
  const row = store.parentalControls.find((r) => r.userId === userId);
  if (
    !row ||
    row.pinResetCodeHash !== codeHash ||
    !row.pinResetExpiresAt ||
    row.pinResetExpiresAt.getTime() <= now.getTime() ||
    row.pinResetAttempts >= PARENTAL_PIN_RESET_CODE_MAX_ATTEMPTS
  ) {
    return null;
  }
  row.pinHash = newPinHash;
  row.failedAttempts = 0;
  row.lockedUntil = null;
  row.pinResetCodeHash = null;
  row.pinResetExpiresAt = null;
  row.pinResetAttempts = 0;
  row.updatedAt = now;
  return row;
}

export async function getChildScreenTimeUsage(
  store: MemoryStorage,
  childId: number,
  usageDate: string,
): Promise<ChildScreenTimeUsageRow | null> {
  return (
    store.childScreenTimeUsage.find((r) => r.childId === childId && r.usageDate === usageDate) ??
    null
  );
}

function findOrCreateUsageRow(
  store: MemoryStorage,
  childId: number,
  usageDate: string,
): ChildScreenTimeUsageRow {
  const existing = store.childScreenTimeUsage.find(
    (r) => r.childId === childId && r.usageDate === usageDate,
  );
  if (existing) return existing;
  const row: ChildScreenTimeUsageRow = {
    id: store.nextChildScreenTimeUsageId++,
    childId,
    usageDate,
    activeMinutes: 0,
    extraMinutesGranted: 0,
    lockedOutAt: null,
    overrideUntil: null,
    updatedAt: new Date(),
  };
  store.childScreenTimeUsage.push(row);
  return row;
}

export async function incrementChildScreenTimeUsage(
  store: MemoryStorage,
  childId: number,
  usageDate: string,
  deltaMinutes: number,
): Promise<ChildScreenTimeUsageRow> {
  const row = findOrCreateUsageRow(store, childId, usageDate);
  row.activeMinutes += deltaMinutes;
  row.updatedAt = new Date();
  return row;
}

export async function grantExtraScreenTimeMinutes(
  store: MemoryStorage,
  childId: number,
  usageDate: string,
  minutes: number,
): Promise<ChildScreenTimeUsageRow> {
  const row = findOrCreateUsageRow(store, childId, usageDate);
  const now = Date.now();
  row.extraMinutesGranted += minutes;
  // Extend a still-running override; otherwise start a fresh one from now.
  const base = Math.max(row.overrideUntil?.getTime() ?? now, now);
  row.overrideUntil = new Date(base + minutes * 60_000);
  row.updatedAt = new Date(now);
  return row;
}
