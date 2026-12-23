/**
 * V1-9: the tablet's map from tile id to that child's picture URL. The list holds only ids and versions; each picture
 * is a separate image the browser caches, so boards stay light. Any failure leaves the standard icons in place.
 * V1-15 (docs/backlog/V1-15-typed-tiles.md): the list also gives the child's typed tiles. The last list loaded is kept
 * on this device for each child, so the board looks the same with no connection; pictures already shown come from the
 * browser's cache.
 */
import { useEffect, useState } from "react";
import { z } from "zod";
import type { TypedTile } from "@shared/communicationBoards";
import { TILE_ICON_PATHS, tileIconImageUrl, tileIconSummarySchema, type TileIconSummary } from "@shared/tileIcons/contract";

export type TileIcons = { pictures: ReadonlyMap<string, string>; typedTiles: readonly TypedTile[] };

const EMPTY: TileIcons = { pictures: new Map(), typedTiles: [] };
const listSchema = z.array(tileIconSummarySchema);
const deviceKey = (childId: number) => `auxel.tileIcons.${childId}`;

function fromRows(childId: number, rows: readonly TileIconSummary[]): TileIcons {
  return {
    pictures: new Map(rows.map((row) => [row.tileId, tileIconImageUrl(childId, row.tileId, row.version)])),
    typedTiles: rows.flatMap((row) => (row.boardId && row.words ? [{ tileId: row.tileId, boardId: row.boardId, words: row.words }] : [])),
  };
}

function readDeviceCopy(childId: number): TileIconSummary[] | null {
  try {
    const parsed = listSchema.safeParse(JSON.parse(window.localStorage.getItem(deviceKey(childId)) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function keepDeviceCopy(childId: number, rows: readonly TileIconSummary[]): void {
  try {
    window.localStorage.setItem(deviceKey(childId), JSON.stringify(rows));
  } catch {
    // Storage full or blocked: only the offline copy is lost; the board shown now is unaffected.
  }
}

export function useTileIcons(childId: number | null | undefined): TileIcons {
  const [icons, setIcons] = useState<TileIcons>(EMPTY);

  useEffect(() => {
    if (childId == null) {
      setIcons(EMPTY);
      return;
    }
    const copy = readDeviceCopy(childId);
    setIcons(copy ? fromRows(childId, copy) : EMPTY);
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`${TILE_ICON_PATHS.list}?childId=${childId}`, { credentials: "include" });
        if (!res.ok) return;
        const parsed = listSchema.safeParse(await res.json());
        if (!parsed.success || cancelled) return;
        keepDeviceCopy(childId, parsed.data);
        setIcons(fromRows(childId, parsed.data));
      } catch {
        // Offline or refused: the board keeps this device's last list, or the standard icons.
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [childId]);

  return icons;
}
