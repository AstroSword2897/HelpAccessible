/** V1-9 tile pictures in Postgres (migration 093). */
import { and, asc, count, eq, sql } from "drizzle-orm";
import { childTileIcons, type ChildTileIconRow } from "@shared/schema";
import type { TileIconWrite } from "../types";
import { requireDatabase } from "../helpers";

export async function listTileIcons(childId: number): Promise<ChildTileIconRow[]> {
  return requireDatabase().select().from(childTileIcons).where(eq(childTileIcons.childId, childId)).orderBy(asc(childTileIcons.tileId));
}

export async function getTileIcon(childId: number, tileId: string): Promise<ChildTileIconRow | undefined> {
  const [row] = await requireDatabase()
    .select()
    .from(childTileIcons)
    .where(and(eq(childTileIcons.childId, childId), eq(childTileIcons.tileId, tileId)))
    .limit(1);
  return row;
}

export async function countTileIcons(childId: number): Promise<number> {
  const [row] = await requireDatabase().select({ n: count() }).from(childTileIcons).where(eq(childTileIcons.childId, childId));
  return Number(row?.n ?? 0);
}

export async function upsertTileIcon(write: TileIconWrite): Promise<ChildTileIconRow> {
  const now = new Date();
  const typed = { boardId: write.boardId ?? null, words: write.words ?? null };
  const [row] = await requireDatabase()
    .insert(childTileIcons)
    .values({ ...write, ...typed, mime: "image/jpeg", createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [childTileIcons.childId, childTileIcons.tileId],
      set: { image: write.image, width: write.width, height: write.height, sha256: write.sha256, ...typed, updatedAt: sql`NOW()` },
    })
    .returning();
  return row;
}

export async function deleteTileIcon(childId: number, tileId: string): Promise<boolean> {
  const rows = await requireDatabase()
    .delete(childTileIcons)
    .where(and(eq(childTileIcons.childId, childId), eq(childTileIcons.tileId, tileId)))
    .returning({ id: childTileIcons.id });
  return rows.length > 0;
}
