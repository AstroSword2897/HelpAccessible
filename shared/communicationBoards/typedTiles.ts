/**
 * V1-15 (docs/backlog/V1-15-typed-tiles.md): tiles a caregiver adds by typing their words. A typed tile is an ordinary
 * phrase tile that says its words; it is never a safety or distress tile. No network or storage code here.
 */
import { getAacBoard } from "./registry";
import type { AacBoard, AacHotspot } from "./types";

export const TYPED_TILE_MAX_LENGTH = 60;
export const TILE_WORDS_EMPTY = "Type the words for the tile.";
export const TILE_WORDS_TOO_LONG = `Use up to ${TYPED_TILE_MAX_LENGTH} characters for the tile's words.`;
export const TILE_WORDS_BAD_CHARACTERS = "The tile's words can only contain letters, numbers, spaces and punctuation.";

export type TypedTile = { tileId: string; boardId: string; words: string };

const TYPED_TILE_ID = /^custom-[0-9a-f]{32}$/;
const CONTROL_CHARACTER = /\p{Cc}/u;

export function isTypedTileId(tileId: string): boolean {
  return TYPED_TILE_ID.test(tileId);
}

export function newTypedTileId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return `custom-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** Trimmed, with each run of spaces (or other white space) made one space. */
export function normalizeTileWords(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

/** What's wrong with already-normalized words, or null when they can go on a tile. */
export function tileWordsProblem(words: string): string | null {
  if (words.length === 0) return TILE_WORDS_EMPTY;
  if (words.length > TYPED_TILE_MAX_LENGTH) return TILE_WORDS_TOO_LONG;
  if (CONTROL_CHARACTER.test(words)) return TILE_WORDS_BAD_CHARACTERS;
  return null;
}

/** Only boards drawn as tiles; letters, the pain scale and picture boards keep their fixed layouts. */
export function isTypedTileBoard(boardId: string): boolean {
  return getAacBoard(boardId)?.layout === "tiles";
}

function typedHotspot(tile: TypedTile): AacHotspot {
  return { tileId: tile.tileId, page: 0, x: 0, y: 0, w: 0, h: 0, label: tile.words, speak: tile.words, kind: "phrase" };
}

/** The board with its typed tiles after its own tiles on the first page. Returns the same board when nothing is added. */
export function withTypedTiles(board: AacBoard, typed: readonly TypedTile[]): AacBoard {
  if (board.layout !== "tiles") return board;
  const added = typed.filter((tile) => tile.boardId === board.id).map(typedHotspot);
  return added.length === 0 ? board : { ...board, hotspots: [...board.hotspots, ...added] };
}
