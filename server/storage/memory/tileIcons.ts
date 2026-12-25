/** V1-9 tile pictures in memory, matching Postgres (one row per child and tile). */
import type { ChildTileIconRow } from "@shared/schema";
import type { MemoryStorage } from "../MemoryStorage";
import type { TileIconWrite } from "../types";

export async function listTileIcons(store: MemoryStorage, childId: number): Promise<ChildTileIconRow[]> {
  return store.tileIconsList.filter((r) => r.childId === childId).sort((a, b) => a.tileId.localeCompare(b.tileId));
}

export async function getTileIcon(store: MemoryStorage, childId: number, tileId: string): Promise<ChildTileIconRow | undefined> {
  return store.tileIconsList.find((r) => r.childId === childId && r.tileId === tileId);
}

export async function countTileIcons(store: MemoryStorage, childId: number): Promise<number> {
  return store.tileIconsList.filter((r) => r.childId === childId).length;
}

export async function upsertTileIcon(store: MemoryStorage, write: TileIconWrite): Promise<ChildTileIconRow> {
  const now = new Date();
  const typed = { boardId: write.boardId ?? null, words: write.words ?? null };
  const existing = store.tileIconsList.find((r) => r.childId === write.childId && r.tileId === write.tileId);
  if (existing) {
    const updated: ChildTileIconRow = { ...existing, ...write, ...typed, image: new Uint8Array(write.image), updatedAt: now };
    store.tileIconsList = store.tileIconsList.map((r) => (r.id === existing.id ? updated : r));
    return updated;
  }
  const inserted: ChildTileIconRow = {
    ...write,
    ...typed,
    image: new Uint8Array(write.image),
    id: store.nextTileIconId,
    mime: "image/jpeg",
    createdAt: now,
    updatedAt: now,
  };
  store.nextTileIconId += 1;
  store.tileIconsList = [...store.tileIconsList, inserted];
  return inserted;
}

export async function deleteTileIcon(store: MemoryStorage, childId: number, tileId: string): Promise<boolean> {
  const before = store.tileIconsList.length;
  store.tileIconsList = store.tileIconsList.filter((r) => !(r.childId === childId && r.tileId === tileId));
  return store.tileIconsList.length < before;
}
