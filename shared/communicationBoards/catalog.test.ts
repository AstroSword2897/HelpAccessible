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

  it("Not safe is the only mental-health safety tile, and it is server-resolvable (TALK-3)", () => {
    const hotspot = getAacHotspot("mental-health", "not-safe", 1);
    expect(hotspot?.kind).toBe("safety");
    expect(hotspot?.routeTo).toBe("crisis");
    const safety = AAC_BOARD_CATALOG.flatMap((b) => b.hotspots.filter((h) => h.kind === "safety").map((h) => `${b.id}/${h.tileId}`));
    expect(safety).toEqual(["mental-health/not-safe"]);
  });

  it("Abuse, Trauma and Suicide are no longer on any board (TALK-3)", () => {
    for (const tileId of ["abuse", "trauma", "suicide"]) {
      for (const board of AAC_BOARD_CATALOG) {
        expect(board.hotspots.some((h) => h.tileId === tileId), `${board.id}/${tileId}`).toBe(false);
      }
      expect(isSafetyHotspot("mental-health", tileId)).toBe(false);
    }
  });

  it("the ICU board is shown as Physical Health, keeps its id, and has no 'I want a nurse' (TALK-3)", () => {
    const board = AAC_BOARD_CATALOG.find((b) => b.id === "icu");
    expect(board?.title).toBe("Physical Health");
    expect(AAC_BOARD_CATALOG.some((b) => b.title === "ICU")).toBe(false);
    const words = board!.hotspots.filter((h) => h.page === 0).map((h) => h.label);
    expect(words).not.toContain("I want a nurse");
    expect(words.slice(0, 11)).toEqual([
      "I want to sleep", "I want to pray", "I want quiet", "I love you", "Turn off the light please",
      "I want to sit up", "I want to lie down", "Yes", "No", "I need suction", "I am afraid",
    ]);
    // The separate "Nurse" word on Who & subjects stays.
    expect(getAacHotspot("mental-health", "nurse", 1)?.label).toBe("Nurse");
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
