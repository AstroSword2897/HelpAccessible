import { describe, expect, it } from "vitest";
import { AAC_BOARD_IDS } from "./catalog";
import { getAacBoard } from "./registry";
import { withTypedTiles } from "./typedTiles";
import { validateTabletEventPayload } from "./validateTabletEvent";

// 2026-10-28 (docs/backlog/V1-3-talk-core-support-words.md §3): a child's distress or pain report is its own record,
// accepted only for a real distress tile or the pain-scale message, so an ordinary tile can't be logged as distress.
const hotspots = AAC_BOARD_IDS.flatMap((boardId) => (getAacBoard(boardId)?.hotspots ?? []).map((h) => ({ boardId, ...h })));
const distressTile = hotspots.find((h) => h.adaptiveSignal === "distress")!;
const ordinaryTile = hotspots.find((h) => !h.adaptiveSignal && h.kind !== "letter")!;

describe("distress_reported", () => {
  it("is accepted for a registered distress tile", () => {
    expect(distressTile).toBeDefined();
    expect(validateTabletEventPayload({ eventType: "distress_reported", payload: { boardId: distressTile.boardId, tileId: distressTile.tileId } })).toEqual({ ok: true });
  });

  it("is accepted for a pain-scale message", () => {
    expect(validateTabletEventPayload({ eventType: "distress_reported", payload: { boardId: "pain-scale", tileId: "pain-composed" } })).toEqual({ ok: true });
  });

  it("is refused for an ordinary tile, an unknown tile, or a missing board", () => {
    for (const payload of [
      { boardId: ordinaryTile.boardId, tileId: ordinaryTile.tileId },
      { boardId: distressTile.boardId, tileId: "not-a-tile" },
      { tileId: distressTile.tileId },
      { boardId: "daily", tileId: "pain-composed" },
    ]) {
      expect(validateTabletEventPayload({ eventType: "distress_reported", payload }).ok, JSON.stringify(payload)).toBe(false);
    }
  });
});

// V1-15 (docs/backlog/V1-15-typed-tiles.md): a tile a caregiver typed is accepted like a spelled message (its words
// aren't in the catalog), but only as an ordinary phrase on a board drawn as tiles, never as a safety or distress tile.
describe("V1-15 typed-tile taps", () => {
  const TYPED_ID = `custom-${"0123456789abcdef".repeat(2)}`;
  const tile = withTypedTiles(getAacBoard("daily-activities")!, [
    { tileId: TYPED_ID, boardId: "daily-activities", words: "Grandma's house" },
  ]).hotspots.at(-1)!;
  // The payload ChildTablet's handleBoardHotspot builds for a tap.
  const tap = (over: Record<string, unknown> = {}) => ({
    eventType: "communication_tap",
    payload: { boardId: "daily-activities", tileId: tile.tileId, page: tile.page, text: tile.speak, kind: tile.kind, catalogVersion: "v", ...over },
  });

  it("accepts a typed-tile tap built the way the tablet builds it", () => {
    expect(validateTabletEventPayload(tap())).toEqual({ ok: true });
  });

  it("refuses it as a safety tile, on a board not drawn as tiles, with text outside the rules, or with a bad id", () => {
    for (const over of [
      { kind: "safety" },
      { kind: "letter" },
      { boardId: "alphabet" },
      { boardId: "pain-scale" },
      { boardId: "no-such-board" },
      { text: "a".repeat(61) },
      { text: " Grandma's house" },
      { text: "Grandma's  house" },
      { text: "Hi\u0007there" },
      { tileId: `custom-${"A".repeat(32)}` },
      { tileId: "custom-xyz" },
    ]) {
      expect(validateTabletEventPayload(tap(over)).ok, JSON.stringify(over)).toBe(false);
    }
  });

  it("never accepts a typed tile as a distress report", () => {
    expect(validateTabletEventPayload({ eventType: "distress_reported", payload: { boardId: "daily-activities", tileId: TYPED_ID } }).ok).toBe(false);
  });
});
