import { describe, expect, it } from "vitest";
import { AAC_BOARD_CATALOG } from "./catalog";
import { prepareSpeakableText } from "@shared/pronunciation/prepareSpeakableText";

// V1-8 (docs/backlog/V1-8-ipad-daily-tiles.md): iPad tiles next to the TV tiles in Daily Activities.
const daily = AAC_BOARD_CATALOG.find((board) => board.id === "daily-activities")!;
const phraseTiles = daily.hotspots.filter((tile) => tile.kind !== "letter");

describe("V1-8 iPad tiles", () => {
  it("adds both tiles straight after 'Turn off the TV please', with exact label and speech", () => {
    const ids = phraseTiles.map((tile) => tile.tileId);
    const after = ids.indexOf("tv-off");
    expect(ids.slice(after + 1, after + 3)).toEqual(["ipad-want", "ipad-ask"]);
    const byId = Object.fromEntries(phraseTiles.map((tile) => [tile.tileId, tile]));
    expect(byId["ipad-want"]).toMatchObject({ label: "I want my iPad", speak: "I want my iPad" });
    expect(byId["ipad-ask"]).toMatchObject({ label: "Can I have the iPad?", speak: "Can I have the iPad?" });
    expect(byId["ipad-want"].adaptiveSignal).toBeUndefined();
    expect(byId["ipad-ask"].adaptiveSignal).toBeUndefined();
  });

  it("exists only on Daily Activities", () => {
    const elsewhere = AAC_BOARD_CATALOG.filter((board) => board.id !== "daily-activities")
      .flatMap((board) => board.hotspots)
      .filter((tile) => tile.tileId.startsWith("ipad-"));
    expect(elsewhere).toEqual([]);
  });

  it("is spoken as written", () => {
    expect(prepareSpeakableText("I want my iPad")).toBe("I want my iPad");
    expect(prepareSpeakableText("Can I have the iPad?")).toBe("Can I have the iPad?");
  });
});
