/**
 * V1-9 (docs/backlog/V1-9-tile-photo-icons.md): a caregiver's own photo or picture as a tile's icon. The limits keep
 * the app light: one picture is at most 50 KB, and a child has at most 100.
 */
import { z } from "zod";
import { AAC_BOARD_CATALOG, normalizeTileWords, tileWordsProblem } from "@shared/communicationBoards";

export const TILE_ICON_MAX_BYTES = 51_200;
export const TILE_ICON_MAX_DIMENSION = 512;
/** The square size the browser draws the picture at. */
export const TILE_ICON_TARGET_SIZE = 256;
export const MAX_TILE_ICONS_PER_CHILD = 100;
export const TILE_ICON_MIME = "image/jpeg";

/** Base64 length of the largest allowed picture; longer strings are refused before decoding. */
const MAX_BASE64_LENGTH = Math.ceil(TILE_ICON_MAX_BYTES / 3) * 4;
const STRICT_BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Ordinary phrase tiles on boards drawn as tiles. Letters, pain-scale points and safety tiles keep their standard
 * icons so they always look the same.
 */
const ELIGIBLE_TILE_IDS: ReadonlySet<string> = new Set(
  AAC_BOARD_CATALOG.filter((board) => board.layout === "tiles")
    .flatMap((board) => board.hotspots)
    .filter((tile) => tile.kind === "phrase")
    .map((tile) => tile.tileId),
);

export function isTileIconEligible(tileId: string): boolean {
  return ELIGIBLE_TILE_IDS.has(tileId);
}

/** V1-15: a typed tile's words, cleaned up (trimmed, single spaces) and checked. */
const tileWordsSchema = z
  .string()
  .transform(normalizeTileWords)
  .superRefine((words, ctx) => {
    const problem = tileWordsProblem(words);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

export const tileIconUploadSchema = z.object({
  childId: z.number().int().positive(),
  imageBase64: z.string().min(4).max(MAX_BASE64_LENGTH).regex(STRICT_BASE64, "Picture must be base64"),
  /** V1-15: only for a typed tile (docs/backlog/V1-15-typed-tiles.md), together with its words. */
  boardId: z.string().min(1).max(40).optional(),
  words: tileWordsSchema.optional(),
});

export const tileIconSummarySchema = z.object({
  tileId: z.string(),
  /** sha256 of the stored picture; it changes when the picture does. */
  version: z.string().regex(/^[0-9a-f]{64}$/),
  updatedAt: z.string(),
  /** V1-15: present only for a typed tile. */
  boardId: z.string().optional(),
  words: z.string().optional(),
});
export type TileIconSummary = z.infer<typeof tileIconSummarySchema>;

export const tileIconChildQuerySchema = z.object({
  childId: z.coerce.number().int().positive(),
});

export const TILE_ICON_PATHS = {
  list: "/api/tile-icons",
  image: "/api/tile-icons/:tileId/image",
  item: "/api/tile-icons/:tileId",
} as const;

export function tileIconImageUrl(childId: number, tileId: string, version: string): string {
  return `/api/tile-icons/${encodeURIComponent(tileId)}/image?childId=${childId}&v=${version}`;
}
