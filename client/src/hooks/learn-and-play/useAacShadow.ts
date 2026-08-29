import { useMemo } from "react";
import {
  rankAacShadowSlots,
  type Core40Symbol,
  type RankAacShadowInput,
} from "@shared/learn-and-play/play-comm";

/**
 * Client AAC shadow — same pure rankAacShadowSlots as the server twin.
 * No ML, no adaptive state vector.
 */
export function useAacShadow(input: RankAacShadowInput): Core40Symbol[] {
  const recencyKey = JSON.stringify(input.recency ?? []);
  const tagsKey = input.contextTagIds.join(",");
  const allowKey = input.symbolIdAllowlist?.join(",") ?? "";
  return useMemo(
    () =>
      rankAacShadowSlots({
        contextTagIds: input.contextTagIds,
        recency: input.recency,
        catalog: input.catalog,
        symbolIdAllowlist: input.symbolIdAllowlist,
      }),
    [tagsKey, recencyKey, allowKey, input.catalog, input.contextTagIds, input.recency, input.symbolIdAllowlist],
  );
}
