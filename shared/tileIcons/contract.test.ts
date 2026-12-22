import { describe, expect, it } from "vitest";
import { AAC_BOARD_CATALOG } from "@shared/communicationBoards";
import {
  MAX_TILE_ICONS_PER_CHILD,
  TILE_ICON_MAX_BYTES,
  TILE_ICON_MAX_DIMENSION,
  TILE_ICON_TARGET_SIZE,
  isTileIconEligible,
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
});
