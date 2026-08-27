import { storageKeyForChild } from "@shared/learn-and-play";
import type { QuietModeBaselineSnapshot, QuietModeDelta } from "@shared/learn-and-play/play-comm";

export const QUIET_MODE_STORAGE_SUFFIX = "quiet_mode" as const;

export function quietModeStorageKey(childId: number): string {
  return storageKeyForChild(childId, QUIET_MODE_STORAGE_SUFFIX);
}

export interface QuietModePersisted {
  active: boolean;
  baseline: QuietModeBaselineSnapshot;
  delta: QuietModeDelta | null;
}

export function loadQuietModePersisted(childId: number): QuietModePersisted | null {
  try {
    const raw = localStorage.getItem(quietModeStorageKey(childId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as QuietModePersisted;
    if (typeof parsed?.active !== "boolean" || !parsed.baseline) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveQuietModePersisted(childId: number, value: QuietModePersisted): void {
  try {
    localStorage.setItem(quietModeStorageKey(childId), JSON.stringify(value));
  } catch {
    /* ignore quota */
  }
}

export function clearQuietModePersisted(childId: number): void {
  try {
    localStorage.removeItem(quietModeStorageKey(childId));
  } catch {
    /* ignore */
  }
}
