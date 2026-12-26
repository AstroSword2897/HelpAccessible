import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AAC_BOARD_CATALOG, getAacBoard } from "@shared/communicationBoards";
import { BoardTileGrid } from "./BoardTileGrid";

// V1-10: the icon, picture and label are sized from the tile (container units), per help level.
const board = getAacBoard("daily-activities")!;
const tv = board.hotspots.find((t) => t.tileId === "tv-on")!;

function tileAt(level: 1 | 2 | 3, pictures = new Map<string, string>()) {
  const view = render(<BoardTileGrid board={board} pageIndex={tv.page} supportLevel={level} tilePictures={pictures} onTileTap={vi.fn()} />);
  return { ...view, button: screen.getByRole("button", { name: tv.label }) };
}

describe("BoardTileGrid tile sizes", () => {
  // Browsers with container units (iOS 16+, Chrome 105+); the fallback case below turns this off.
  beforeEach(() => vi.stubGlobal("CSS", { supports: (property: string, value: string) => property === "width" && value === "1cqi" }));
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [1, "clamp(2.25rem, 30cqi, 3.5rem)", "clamp(0.875rem, 7cqi, 1rem)"],
    [2, "clamp(2.5rem, 34cqi, 4.25rem)", "clamp(0.9375rem, 7.5cqi, 1.125rem)"],
    [3, "clamp(3rem, 40cqi, 5.5rem)", "clamp(1rem, 8cqi, 1.375rem)"],
  ] as const)("level %i sizes the icon and label from the tile", (level, icon, label) => {
    const { button, unmount } = tileAt(level);
    expect(button.style.getPropertyValue("container-type")).toBe("inline-size");
    expect(button.style.getPropertyValue("--tile-icon-size")).toBe(icon);
    expect(button.style.getPropertyValue("--tile-label-size")).toBe(label);
    unmount();
  });

  it("the orb, its symbol and the label read the tile's sizes", () => {
    const { button } = tileAt(2);
    const orb = button.querySelector<HTMLElement>(".aac-icon-orb")!;
    expect(orb.style.width).toBe("var(--tile-icon-size)");
    expect(orb.style.height).toBe("var(--tile-icon-size)");
    const symbol = orb.querySelector<SVGElement>("svg")!;
    expect(symbol.style.width).toBe("calc(var(--tile-icon-size) * 0.5)");
    const label = Array.from(button.querySelectorAll<HTMLElement>("span")).at(-1)!;
    expect(label.style.fontSize).toBe("var(--tile-label-size)");
  });

  it("a picture takes the same size as the icon it replaces", () => {
    const { button } = tileAt(3, new Map([["tv-on", "/x"]]));
    const img = button.querySelector<HTMLImageElement>("img")!;
    expect(img.style.width).toBe("var(--tile-icon-size)");
    expect(img.style.height).toBe("var(--tile-icon-size)");
  });

  it("without container units, uses the level's fixed minimum so icons never collapse", () => {
    vi.stubGlobal("CSS", { supports: () => false });
    const { button } = tileAt(3);
    expect(button.style.getPropertyValue("--tile-icon-size")).toBe("3rem");
    expect(button.style.getPropertyValue("--tile-label-size")).toBe("1rem");
  });

  it("a safety tile is sized the same way and still never shows a picture", () => {
    const safetyBoard = AAC_BOARD_CATALOG.find((b) => b.layout === "tiles" && b.hotspots.some((t) => t.kind === "safety"))!;
    const safety = safetyBoard.hotspots.find((t) => t.kind === "safety")!;
    render(<BoardTileGrid board={safetyBoard} pageIndex={safety.page} supportLevel={3} tilePictures={new Map([[safety.tileId, "/x"]])} onTileTap={vi.fn()} />);
    const button = screen.getByRole("button", { name: safety.label });
    expect(button.style.getPropertyValue("--tile-icon-size")).toBe("clamp(3rem, 40cqi, 5.5rem)");
    expect(button.querySelector("img")).toBeNull();
  });
});
