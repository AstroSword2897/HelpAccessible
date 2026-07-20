import { describe, expect, it } from "vitest";
import { AAC_BOARD_CATALOG, AAC_BOARD_IDS } from "./catalog";
import { getAacHotspot, isSafetyHotspot, validateCommunicationTapPayload } from "./registry";
import { validateTabletEventPayload } from "./validateTabletEvent";

describe("communicationBoards catalog", () => {
  it("includes all communication board packs and no Core Talk board", () => {
    expect(AAC_BOARD_IDS).not.toContain("core");
    expect(AAC_BOARD_IDS).toContain("daily-activities");
    expect(AAC_BOARD_IDS).toContain("conversational");
    expect(AAC_BOARD_IDS).toContain("icu");
    expect(AAC_BOARD_IDS).toContain("pain-scale");
    expect(AAC_BOARD_IDS).toContain("mental-health");
    expect(AAC_BOARD_IDS).toContain("feelings");
    expect(AAC_BOARD_IDS).toContain("simple");
    expect(AAC_BOARD_IDS).toContain("alphabet");
  });

  it("every board has pages and hotspots for symbol-button rendering", () => {
    for (const board of AAC_BOARD_CATALOG) {
      expect(board.pages.length, board.id).toBeGreaterThan(0);
      expect(board.hotspots.length, board.id).toBeGreaterThan(0);
      expect(["tiles", "pain-composer", "spell", "image-hotspots"]).toContain(board.layout);
    }
  });

  it("alphabet letters use a 9-8-9 layout", () => {
    const alphabet = AAC_BOARD_CATALOG.find((b) => b.id === "alphabet");
    expect(alphabet).toBeDefined();
    const letters = alphabet!.hotspots.filter((h) => h.kind === "letter").map((h) => h.label);
    expect(letters).toEqual("ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""));
    // Middle row (J–Q) should be inset vs outer rows (centered startX differs).
    const a = alphabet!.hotspots.find((h) => h.label === "A")!;
    const j = alphabet!.hotspots.find((h) => h.label === "J")!;
    expect(j.x).toBeGreaterThan(a.x);
  });

  it("every safety tile routes to crisis", () => {
    const safetyTiles = AAC_BOARD_CATALOG.flatMap((b) =>
      b.hotspots.filter((h) => h.kind === "safety"),
    );
    expect(safetyTiles.length).toBeGreaterThan(0);
    for (const tile of safetyTiles) {
      expect(tile.routeTo).toBe("crisis");
      expect(isSafetyHotspot(
        AAC_BOARD_CATALOG.find((b) => b.hotspots.includes(tile))!.id,
        tile.tileId,
      )).toBe(true);
    }
  });

  it("mental-health safety tiles are server-resolvable", () => {
    for (const tileId of ["suicide", "not-safe", "abuse", "trauma"]) {
      const hotspot = getAacHotspot("mental-health", tileId, 1);
      expect(hotspot?.kind).toBe("safety");
      expect(hotspot?.routeTo).toBe("crisis");
    }
  });
});

describe("validateTabletEventPayload", () => {
  it("accepts legacy core intent-only taps", () => {
    const result = validateTabletEventPayload({
      eventType: "communication_tap",
      payload: { intent: "help" },
    });
    expect(result.ok).toBe(true);
  });

  it("accepts enriched core taps", () => {
    const result = validateTabletEventPayload({
      eventType: "communication_tap",
      payload: {
        boardId: "core",
        tileId: "help",
        text: "Help me please",
        kind: "phrase",
        intent: "help",
      },
    });
    expect(result.ok).toBe(true);
  });

  it("rejects unknown board tiles", () => {
    const result = validateTabletEventPayload({
      eventType: "communication_tap",
      payload: {
        boardId: "icu",
        tileId: "not-a-real-tile",
        text: "Hello",
        kind: "phrase",
      },
    });
    expect(result.ok).toBe(false);
  });

  it("rejects mismatched speak text", () => {
    const hotspot = getAacHotspot("simple", "yes");
    expect(hotspot).toBeDefined();
    const result = validateTabletEventPayload({
      eventType: "communication_tap",
      payload: {
        boardId: "simple",
        tileId: "yes",
        text: "Wrong text",
        kind: "phrase",
      },
    });
    expect(result.ok).toBe(false);
  });

  it("validateCommunicationTapPayload mirrors registry", () => {
    const hotspot = getAacHotspot("daily-activities", "hungry");
    expect(hotspot).toBeDefined();
    const ok = validateCommunicationTapPayload({
      boardId: "daily-activities",
      tileId: "hungry",
      text: hotspot!.speak,
      kind: "phrase",
    });
    expect(ok.ok).toBe(true);
  });
});
