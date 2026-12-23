import { describe, expect, it } from "vitest";
import { AAC_BOARD_CATALOG } from "./catalog";
import { getAacBoard } from "./registry";
import { aacHotspotSchema } from "./types";
import {
  TILE_WORDS_BAD_CHARACTERS,
  TILE_WORDS_EMPTY,
  TILE_WORDS_TOO_LONG,
  isTypedTileBoard,
  isTypedTileId,
  newTypedTileId,
  normalizeTileWords,
  tileWordsProblem,
  withTypedTiles,
  type TypedTile,
} from "./typedTiles";

// V1-15 (docs/backlog/V1-15-typed-tiles.md): tiles a caregiver adds by typing their words.
const daily = getAacBoard("daily-activities")!;
const typed = (boardId: string, words: string, digit = "1"): TypedTile => ({ tileId: `custom-${digit.repeat(32)}`, boardId, words });

describe("V1-15 typed tile ids", () => {
  it("accepts only custom- followed by 32 lower-case hexadecimal characters", () => {
    expect(isTypedTileId(`custom-${"0123456789abcdef".repeat(2)}`)).toBe(true);
    for (const id of [`custom-${"a".repeat(31)}`, `custom-${"a".repeat(33)}`, `custom-${"A".repeat(32)}`, `custom-${"g".repeat(32)}`, ` custom-${"a".repeat(32)}`, "custom-", "tv-on", ""]) {
      expect(isTypedTileId(id), id).toBe(false);
    }
  });

  it("no built-in tile has a typed id", () => {
    for (const board of AAC_BOARD_CATALOG) for (const tile of board.hotspots) expect(isTypedTileId(tile.tileId), tile.tileId).toBe(false);
  });

  it("makes a new typed id each time", () => {
    const first = newTypedTileId();
    const second = newTypedTileId();
    expect(isTypedTileId(first)).toBe(true);
    expect(isTypedTileId(second)).toBe(true);
    expect(first).not.toBe(second);
  });
});

describe("V1-15 the tile's words", () => {
  it("are trimmed, and runs of spaces become one space", () => {
    expect(normalizeTileWords("  Grandma's   house \n")).toBe("Grandma's house");
    expect(normalizeTileWords("\t \n")).toBe("");
  });

  it("must be 1 to 60 characters with no control characters", () => {
    expect(tileWordsProblem("")).toBe(TILE_WORDS_EMPTY);
    expect(tileWordsProblem("a".repeat(60))).toBeNull();
    expect(tileWordsProblem("a".repeat(61))).toBe(TILE_WORDS_TOO_LONG);
    expect(tileWordsProblem("Hi\u0007there")).toBe(TILE_WORDS_BAD_CHARACTERS);
    expect(tileWordsProblem("Grandma's house!")).toBeNull();
    expect(tileWordsProblem("Abuela, ¿dónde estás?")).toBeNull();
    expect(TILE_WORDS_TOO_LONG).toBe("Use up to 60 characters for the tile's words.");
    expect(TILE_WORDS_BAD_CHARACTERS).toBe("The tile's words can only contain letters, numbers, spaces and punctuation.");
  });
});

describe("V1-15 typed tiles on a board", () => {
  it("only boards drawn as tiles can have typed tiles", () => {
    for (const board of AAC_BOARD_CATALOG) expect(isTypedTileBoard(board.id), board.id).toBe(board.layout === "tiles");
    expect(isTypedTileBoard("no-such-board")).toBe(false);
  });

  it("adds this board's typed tiles after its own tiles on the first page, as phrase tiles that say their words", () => {
    const before = JSON.stringify(daily);
    const result = withTypedTiles(daily, [typed("daily-activities", "Grandma's house"), typed("feelings", "Sleepy", "2")]);
    expect(result.hotspots.slice(0, daily.hotspots.length)).toEqual(daily.hotspots);
    const added = result.hotspots.slice(daily.hotspots.length);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ tileId: `custom-${"1".repeat(32)}`, page: 0, label: "Grandma's house", speak: "Grandma's house", kind: "phrase" });
    expect(added[0]).not.toHaveProperty("routeTo");
    expect(added[0]).not.toHaveProperty("adaptiveSignal");
    expect(aacHotspotSchema.safeParse(added[0]).success).toBe(true);
    // The board itself is not changed.
    expect(JSON.stringify(daily)).toBe(before);
  });

  it("never changes a board that isn't drawn as tiles, or a board with no typed tiles", () => {
    for (const boardId of ["alphabet", "pain-scale"]) {
      const board = getAacBoard(boardId)!;
      expect(withTypedTiles(board, [typed(boardId, "Hello")])).toBe(board);
    }
    expect(withTypedTiles(daily, [typed("feelings", "Sleepy")])).toBe(daily);
  });
});
