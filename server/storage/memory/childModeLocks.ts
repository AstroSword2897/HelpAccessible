import type { ChildModeLockRow } from "@shared/schema";
import type { MemoryStorage } from "../MemoryStorage";

export async function getChildModeLock(
  store: MemoryStorage,
  tokenHash: string,
): Promise<ChildModeLockRow | null> {
  return store.childModeLocks.find((r) => r.tokenHash === tokenHash) ?? null;
}

export async function setChildModeLock(
  store: MemoryStorage,
  tokenHash: string,
  values: { userId: number; childId: number },
): Promise<ChildModeLockRow> {
  const existing = store.childModeLocks.find((r) => r.tokenHash === tokenHash);
  const now = new Date();
  if (existing) {
    existing.userId = values.userId;
    existing.childId = values.childId;
    existing.enteredAt = now;
    return existing;
  }
  const row: ChildModeLockRow = {
    id: store.nextChildModeLockId++,
    tokenHash,
    userId: values.userId,
    childId: values.childId,
    enteredAt: now,
  };
  store.childModeLocks.push(row);
  return row;
}

export async function clearChildModeLock(store: MemoryStorage, tokenHash: string): Promise<void> {
  store.childModeLocks = store.childModeLocks.filter((r) => r.tokenHash !== tokenHash);
}
