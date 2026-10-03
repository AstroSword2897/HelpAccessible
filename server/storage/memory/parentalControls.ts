import type { ParentalControlsRow, ChildScreenTimeUsageRow } from "@shared/schema";
import {
  PARENTAL_PIN_LOCKOUT_MS,
  PARENTAL_PIN_MAX_FAILED_ATTEMPTS,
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
