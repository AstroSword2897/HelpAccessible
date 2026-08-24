/** Session id helpers for play-comm drafts (shared iPad isolation). */

const SESSION_PREFIX = "auxel_lap_v1";

export function lapSessionStorageKey(childId: string | number): string {
  return `${SESSION_PREFIX}:${childId}:session`;
}

/** Read or create a stable session id for the active child. */
export function getOrCreateLapSessionId(childId: string | number): string {
  const key = lapSessionStorageKey(childId);
  try {
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const next = String(Date.now());
    sessionStorage.setItem(key, next);
    return next;
  } catch {
    return `fallback:${childId}`;
  }
}
