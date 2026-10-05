import type { PlaytimeSessionRow } from "@shared/schema";
import type { MemoryStorage } from "../MemoryStorage";
import type { PlaytimeSessionUpdate, PlaytimeSessionVersion } from "../db/playtimeSessions";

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
    if (update.requiredSubdomainIds !== undefined) existing.requiredSubdomainIds = update.requiredSubdomainIds;
    if (update.completedRequiredSubdomainIds !== undefined) {
      existing.completedRequiredSubdomainIds = update.completedRequiredSubdomainIds;
    }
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
    requiredSubdomainIds: update.requiredSubdomainIds ?? [],
    completedRequiredSubdomainIds: update.completedRequiredSubdomainIds ?? [],
    updatedAt: now,
  };
  store.playtimeSessions.push(row);
  return row;
}

function isSameVersion(row: PlaytimeSessionRow | null, expected: PlaytimeSessionVersion): boolean {
  if (expected === null) return row === null;
  if (!row || row.state !== expected.state) return false;
  return (row.startedAt?.getTime() ?? null) === (expected.startedAt?.getTime() ?? null);
}

/** Same compare-and-set contract as the DB version; no await between check and write, so it is
 *  atomic within the process. */
export async function updatePlaytimeSessionStateIfUnchanged(
  store: MemoryStorage,
  childId: number,
  expected: PlaytimeSessionVersion,
  update: PlaytimeSessionUpdate,
): Promise<PlaytimeSessionRow | null> {
  const existing = store.playtimeSessions.find((r) => r.childId === childId) ?? null;
  if (!isSameVersion(existing, expected)) return null;
  return upsertPlaytimeSessionState(store, childId, update);
}

/** Same contract as the DB version; synchronous here, so it is atomic within the process. */
export async function markPlaytimeRequiredActivityComplete(
  store: MemoryStorage,
  childId: number,
  subdomainId: string,
): Promise<boolean> {
  const row = store.playtimeSessions.find((r) => r.childId === childId);
  if (!row || (row.state !== "STARTING" && row.state !== "ACTIVE")) return false;
  if (!row.requiredSubdomainIds.includes(subdomainId)) return false;
  if (row.completedRequiredSubdomainIds.includes(subdomainId)) return false;
  row.completedRequiredSubdomainIds = [...row.completedRequiredSubdomainIds, subdomainId];
  row.updatedAt = new Date();
  return true;
}
