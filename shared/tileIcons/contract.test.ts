import { describe, expect, it } from "vitest";
import { AAC_BOARD_CATALOG } from "@shared/communicationBoards";
import {
  MAX_TILE_ICONS_PER_CHILD,
  TILE_ICON_MAX_BYTES,
  TILE_ICON_MAX_DIMENSION,
  TILE_ICON_TARGET_SIZE,
  isTileIconEligible,
  tileIconSummarySchema,
  tileIconUploadSchema,
} from "./contract";

// V1-9 (docs/backlog/V1-9-tile-photo-icons.md).
describe("V1-9 tile icon contract", () => {
  it("states the limits", () => {
    expect(TILE_ICON_MAX_BYTES).toBe(51_200);
    expect(TILE_ICON_MAX_DIMENSION).toBe(512);
    expect(TILE_ICON_TARGET_SIZE).toBe(256);
    expect(MAX_TILE_ICONS_PER_CHILD).toBe(100);
  });

  it("allows phrase tiles on tile boards only", () => {
    expect(isTileIconEligible("tv-on")).toBe(true);
    expect(isTileIconEligible("something-to-say")).toBe(true);
    expect(isTileIconEligible("not-a-tile")).toBe(false);
    expect(isTileIconEligible("")).toBe(false);
    const all = AAC_BOARD_CATALOG.flatMap((board) => board.hotspots.map((tile) => ({ board, tile })));
    const safety = all.find(({ tile }) => tile.kind === "safety")!;
    const letter = all.find(({ tile }) => tile.kind === "letter")!;
    const scale = all.find(({ tile }) => tile.kind === "scale-point")!;
    expect(isTileIconEligible(safety.tile.tileId)).toBe(false);
    expect(isTileIconEligible(letter.tile.tileId)).toBe(false);
    expect(isTileIconEligible(scale.tile.tileId)).toBe(false);
  });

  it("accepts strict base64 only", () => {
    expect(tileIconUploadSchema.safeParse({ childId: 1, imageBase64: "/9j/4AAQ" }).success).toBe(true);
    expect(tileIconUploadSchema.safeParse({ childId: 1, imageBase64: "data:image/jpeg;base64,/9j/" }).success).toBe(false);
    expect(tileIconUploadSchema.safeParse({ childId: 1, imageBase64: "not base64!" }).success).toBe(false);
    expect(tileIconUploadSchema.safeParse({ childId: 0, imageBase64: "/9j/4AAQ" }).success).toBe(false);
    // Base64 of more than the byte limit is refused by length before decoding.
    expect(tileIconUploadSchema.safeParse({ childId: 1, imageBase64: "A".repeat(Math.ceil((TILE_ICON_MAX_BYTES + 3) / 3) * 4) }).success).toBe(false);
  });

  // V1-15 (docs/backlog/V1-15-typed-tiles.md)
  it("an upload may carry a typed tile's board and words; the words are cleaned up and checked", () => {
    const parsed = tileIconUploadSchema.parse({ childId: 1, imageBase64: "/9j/4AAQ", boardId: "daily-activities", words: "  Grandma's   house " });
    expect(parsed).toMatchObject({ boardId: "daily-activities", words: "Grandma's house" });
    const long = tileIconUploadSchema.safeParse({ childId: 1, imageBase64: "/9j/4AAQ", boardId: "daily-activities", words: "a".repeat(61) });
    expect(long.success).toBe(false);
    expect(long.error?.issues[0]?.message).toBe("Use up to 60 characters for the tile's words.");
    expect(tileIconUploadSchema.safeParse({ childId: 1, imageBase64: "/9j/4AAQ", words: "   " }).success).toBe(false);
    expect(tileIconUploadSchema.parse({ childId: 1, imageBase64: "/9j/4AAQ" })).not.toHaveProperty("words");
  });

  it("a listed typed tile carries its board and words", () => {
    const row = { tileId: `custom-${"a".repeat(32)}`, version: "c".repeat(64), updatedAt: "now", boardId: "daily-activities", words: "Grandma's house" };
    expect(tileIconSummarySchema.parse(row)).toEqual(row);
  });
});
