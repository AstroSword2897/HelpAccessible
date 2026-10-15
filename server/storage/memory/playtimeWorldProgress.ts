import type {
  PlaytimeWorldCustomizationRow,
  PlaytimeWorldProgressRow,
  PlaytimeWorldResetAuditRow,
} from "@shared/schema";
import type { MemoryStorage } from "../MemoryStorage";

/** Returns true iff a new row was inserted (false when (childId, itemId) already existed). */
export async function recordWorldProgressIfNew(
  store: MemoryStorage,
  childId: number,
  itemId: string,
): Promise<boolean> {
  const exists = store.playtimeWorldProgress.some(
    (r) => r.childId === childId && r.itemId === itemId,
  );
  if (exists) return false;
  const row: PlaytimeWorldProgressRow = {
    id: store.nextPlaytimeWorldProgressId++,
    childId,
    itemId,
    occurredAt: new Date(),
  };
  store.playtimeWorldProgress.push(row);
  return true;
}

export async function getEarnedWorldItemIds(
  store: MemoryStorage,
  childId: number,
): Promise<string[]> {
  return store.playtimeWorldProgress
    .filter((r) => r.childId === childId)
    .map((r) => r.itemId);
}

export async function getPlaytimeWorldCustomization(
  store: MemoryStorage,
  childId: number,
): Promise<PlaytimeWorldCustomizationRow | null> {
  return store.playtimeWorldCustomizations.find((r) => r.childId === childId) ?? null;
}

export async function setPlaytimeWorldCustomizationChoice(
  store: MemoryStorage,
  childId: number,
  optionId: string,
  valueId: string,
): Promise<PlaytimeWorldCustomizationRow> {
  const now = new Date();
  const existing = store.playtimeWorldCustomizations.find((r) => r.childId === childId);
  if (existing) {
    existing.choicesJson = { ...existing.choicesJson, [optionId]: valueId };
    existing.updatedAt = now;
    return existing;
  }
  const row: PlaytimeWorldCustomizationRow = {
    childId,
    choicesJson: { [optionId]: valueId },
    updatedAt: now,
  };
  store.playtimeWorldCustomizations.push(row);
  return row;
}

export async function resetPlaytimeWorld(
  store: MemoryStorage,
  childId: number,
  actorUserId: number,
): Promise<{ priorItemCount: number; priorCustomizationCount: number }> {
  if (!actorUserId) {
    throw new Error("playtime_world_reset_actor_required");
  }

  const priorItemCount = store.playtimeWorldProgress.filter((r) => r.childId === childId).length;
  const customization = store.playtimeWorldCustomizations.find((r) => r.childId === childId);
  const priorCustomizationCount = customization
    ? Object.keys(customization.choicesJson ?? {}).length
    : 0;

  store.playtimeWorldProgress = store.playtimeWorldProgress.filter((r) => r.childId !== childId);
  store.playtimeWorldCustomizations = store.playtimeWorldCustomizations.filter(
    (r) => r.childId !== childId,
  );
  store.playtimeWorldVisits = store.playtimeWorldVisits.filter((r) => r.childId !== childId);

  const audit: PlaytimeWorldResetAuditRow = {
    id: store.nextPlaytimeWorldResetAuditId++,
    childId,
    actorUserId,
    priorItemCount,
    priorCustomizationCount,
    resetAt: new Date(),
  };
  store.playtimeWorldResetAudits.push(audit);

  return { priorItemCount, priorCustomizationCount };
}

export async function countPlaytimeWorldResetAudit(
  store: MemoryStorage,
  childId: number,
): Promise<number> {
  return store.playtimeWorldResetAudits.filter((r) => r.childId === childId).length;
}
