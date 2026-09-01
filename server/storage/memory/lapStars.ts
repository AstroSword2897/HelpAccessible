import type { LapStarLedgerRow } from "@shared/schema";
import type { MemoryStorage } from "../MemoryStorage";

export async function getLapStarBalance(store: MemoryStorage, childId: number): Promise<number> {
  return store.lapStarLedger
    .filter((r) => r.childId === childId)
    .reduce((sum, r) => sum + r.delta, 0);
}

export async function recordLapStarDelta(
  store: MemoryStorage,
  input: { childId: number; delta: number; reason: string },
): Promise<number> {
  const row: LapStarLedgerRow = {
    id: store.nextLapStarLedgerId++,
    childId: input.childId,
    delta: input.delta,
    reason: input.reason,
    occurredAt: new Date(),
  };
  store.lapStarLedger.push(row);
  return getLapStarBalance(store, input.childId);
}

export async function listLapStarLedger(store: MemoryStorage, childId: number, limit = 20) {
  return store.lapStarLedger
    .filter((r) => r.childId === childId)
    .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
    .slice(0, limit);
}
