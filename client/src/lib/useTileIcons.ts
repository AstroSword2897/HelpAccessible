/**
 * V1-9: the tablet's map from tile id to that child's picture URL. The list holds only ids and versions; each picture
 * is a separate image the browser caches, so boards stay light. Any failure leaves the standard icons in place.
 */
import { useEffect, useState } from "react";
import { z } from "zod";
import { TILE_ICON_PATHS, tileIconImageUrl, tileIconSummarySchema } from "@shared/tileIcons/contract";

const EMPTY: ReadonlyMap<string, string> = new Map();
const listSchema = z.array(tileIconSummarySchema);

export function useTileIcons(childId: number | null | undefined): ReadonlyMap<string, string> {
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(EMPTY);

  useEffect(() => {
    setPictures(EMPTY);
    if (childId == null) return;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`${TILE_ICON_PATHS.list}?childId=${childId}`, { credentials: "include" });
        if (!res.ok) return;
        const parsed = listSchema.safeParse(await res.json());
        if (!parsed.success || cancelled) return;
        setPictures(new Map(parsed.data.map((row) => [row.tileId, tileIconImageUrl(childId, row.tileId, row.version)])));
      } catch {
        // Offline or refused: the tiles keep their standard icons.
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [childId]);

  return pictures;
}
