import type { LapThemeId } from "@shared/learn-and-play/themeRegistry";
import type { PlaytimeWorldActivityLedgerRow, PlaytimeWorldVisitRow } from "@shared/schema";
import type { MemoryStorage } from "../MemoryStorage";

/** Returns true iff a new row was inserted (false when (childId, trialId) already existed). */
export async function recordWorldActivityIfNew(
  store: MemoryStorage,
  childId: number,
  trialId: string,
  locationId: LapThemeId,
): Promise<boolean> {
  const exists = store.playtimeWorldActivityLedger.some(
    (r) => r.childId === childId && r.trialId === trialId,
  );
  if (exists) return false;
  const row: PlaytimeWorldActivityLedgerRow = {
    id: store.nextPlaytimeWorldActivityLedgerId++,
    childId,
    trialId,
    locationId,
    occurredAt: new Date(),
  };
  store.playtimeWorldActivityLedger.push(row);
  return true;
}

export async function getWorldActivityCountsByLocation(
  store: MemoryStorage,
  childId: number,
): Promise<Record<LapThemeId, number>> {
  const counts: Record<string, number> = {};
  for (const row of store.playtimeWorldActivityLedger) {
    if (row.childId !== childId) continue;
    counts[row.locationId] = (counts[row.locationId] ?? 0) + 1;
  }
  return counts as Record<LapThemeId, number>;
}

export async function getPlaytimeWorldVisit(
  store: MemoryStorage,
  childId: number,
): Promise<PlaytimeWorldVisitRow | null> {
  return store.playtimeWorldVisits.find((r) => r.childId === childId) ?? null;
}

export async function setPlaytimeWorldVisit(
  store: MemoryStorage,
  childId: number,
  lastVisitedLocationId: LapThemeId | null,
): Promise<PlaytimeWorldVisitRow> {
  const existing = store.playtimeWorldVisits.find((r) => r.childId === childId);
  const now = new Date();
  if (existing) {
    existing.lastVisitedLocationId = lastVisitedLocationId;
    existing.updatedAt = now;
    return existing;
  }
  const row: PlaytimeWorldVisitRow = { childId, lastVisitedLocationId, updatedAt: now };
  store.playtimeWorldVisits.push(row);
  return row;
}
