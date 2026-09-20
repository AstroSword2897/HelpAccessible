import type { PlaytimeSessionRow } from "@shared/schema";
import type { MemoryStorage } from "../MemoryStorage";
import type { PlaytimeSessionUpdate } from "../db/playtimeSessions";

export async function getPlaytimeSession(
  store: MemoryStorage,
  childId: number,
): Promise<PlaytimeSessionRow | null> {
  return store.playtimeSessions.find((r) => r.childId === childId) ?? null;
}

/** Mirrors the DB layer's contract: caller passes the full desired shape, this persists it. */
export async function upsertPlaytimeSessionState(
  store: MemoryStorage,
  childId: number,
  update: PlaytimeSessionUpdate,
): Promise<PlaytimeSessionRow> {
  const existing = store.playtimeSessions.find((r) => r.childId === childId);
  const now = new Date();
  if (existing) {
    existing.state = update.state;
    existing.endReason = update.endReason ?? null;
    existing.startedAt = update.startedAt ?? null;
    existing.lastHeartbeatAt = update.lastHeartbeatAt ?? null;
    existing.endedAt = update.endedAt ?? null;
    existing.updatedAt = now;
    return existing;
  }
  const row: PlaytimeSessionRow = {
    id: store.nextPlaytimeSessionId++,
    childId,
    state: update.state,
    endReason: update.endReason ?? null,
    startedAt: update.startedAt ?? null,
    lastHeartbeatAt: update.lastHeartbeatAt ?? null,
    endedAt: update.endedAt ?? null,
    updatedAt: now,
  };
  store.playtimeSessions.push(row);
  return row;
}
