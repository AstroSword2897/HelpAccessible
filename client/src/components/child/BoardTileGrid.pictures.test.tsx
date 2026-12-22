import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AAC_BOARD_CATALOG, getAacBoard } from "@shared/communicationBoards";
import { BoardTileGrid } from "./BoardTileGrid";

// V1-9: a tile with a caregiver picture shows it in place of the standard icon; the label stays.
const board = getAacBoard("daily-activities")!;
const page = board.hotspots.find((t) => t.tileId === "tv-on")!.page;

function renderGrid(pictures: Map<string, string>, onTileTap = vi.fn()) {
  const view = render(
    <BoardTileGrid board={board} pageIndex={page} tilePictures={pictures} onTileTap={onTileTap} />,
  );
  return { ...view, onTileTap };
}

describe("BoardTileGrid tile pictures", () => {
  it("shows the picture as a decorative, lazy image and keeps the label and tap", () => {
    const { onTileTap } = renderGrid(new Map([["tv-on", "/api/tile-icons/tv-on/image?childId=1&v=a"]]));
    const button = screen.getByRole("button", { name: board.hotspots.find((t) => t.tileId === "tv-on")!.label });
    const img = button.querySelector("img");
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute("src", "/api/tile-icons/tv-on/image?childId=1&v=a");
    expect(img).toHaveAttribute("alt", "");
    expect(img).toHaveAttribute("loading", "lazy");
    expect(button.querySelector("svg")).toBeNull();
    fireEvent.click(button);
    expect(onTileTap).toHaveBeenCalledWith(expect.objectContaining({ tileId: "tv-on" }));
  });

  it("falls back to the standard icon when the picture fails to load", () => {
    renderGrid(new Map([["tv-on", "/broken"]]));
    const button = screen.getByRole("button", { name: board.hotspots.find((t) => t.tileId === "tv-on")!.label });
    fireEvent.error(button.querySelector("img")!);
    expect(button.querySelector("img")).toBeNull();
    expect(button.querySelector("svg")).not.toBeNull();
  });

  it("tiles without a picture keep their icon", () => {
    renderGrid(new Map([["tv-on", "/x"]]));
    const images = document.querySelectorAll("img");
    expect(images).toHaveLength(1);
  });

  it("a safety tile never shows a picture, even if one is listed", () => {
    const safetyBoard = AAC_BOARD_CATALOG.find(
      (b) => b.layout === "tiles" && b.hotspots.some((t) => t.kind === "safety"),
    )!;
    const safety = safetyBoard?.hotspots.find((t) => t.kind === "safety");
    expect(safety).toBeDefined();
    render(
      <BoardTileGrid
        board={safetyBoard}
        pageIndex={safety!.page}
        tilePictures={new Map([[safety!.tileId, "/x"]])}
        onTileTap={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: safety!.label }).querySelector("img")).toBeNull();
  });
});
