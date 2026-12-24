import { describe, expect, it } from "vitest";
import { AAC_BOARD_CATALOG } from "@shared/communicationBoards";
import { BY_TILE_ID, iconForTile } from "@/lib/aacTileIcons";

describe("aacTileIcons", () => {
  it("maps every catalog tileId to an icon", () => {
    for (const board of AAC_BOARD_CATALOG) {
      for (const tile of board.hotspots) {
        if (tile.kind === "letter") continue;
        expect(BY_TILE_ID[tile.tileId], `${board.id}/${tile.tileId}`).toBeDefined();
        expect(iconForTile(tile.tileId)).toBeTruthy();
      }
    }
  });

  it("never repeats the same symbol within a single board page", () => {
    for (const board of AAC_BOARD_CATALOG) {
      const pages = new Set(board.hotspots.map((h) => h.page));
      for (const page of pages) {
        const tiles = board.hotspots.filter((h) => h.page === page && h.kind !== "letter");
        const icons = tiles.map((t) => iconForTile(t.tileId));
        const unique = new Set(icons);
        expect(unique.size, `${board.id} page ${page}`).toBe(icons.length);
      }
    }
  });
});

describe("V1-8 iPad tile icons", () => {
  it("uses tablet symbols that no other tile uses", async () => {
    const { Tablet, TabletSmartphone } = await import("lucide-react");
    expect(iconForTile("ipad-want")).toBe(Tablet);
    expect(iconForTile("ipad-ask")).toBe(TabletSmartphone);
    const others = Object.entries(BY_TILE_ID).filter(([id]) => !id.startsWith("ipad-")).map(([, icon]) => icon);
    expect(others).not.toContain(Tablet);
    expect(others).not.toContain(TabletSmartphone);
  });
});
