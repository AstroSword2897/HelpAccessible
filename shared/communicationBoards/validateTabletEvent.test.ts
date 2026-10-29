import { describe, expect, it } from "vitest";
import { AAC_BOARD_IDS } from "./catalog";
import { getAacBoard } from "./registry";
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
