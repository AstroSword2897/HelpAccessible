import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getAacBoard } from "@shared/communicationBoards";
import { BoardTileGrid } from "./BoardTileGrid";

describe("BoardTileGrid adaptive support layout", () => {
  it("reduces visual density without removing AAC choices", () => {
    const board = getAacBoard("daily-activities");
    expect(board).toBeDefined();

    const { container, rerender } = render(
      <BoardTileGrid
        board={board!}
        pageIndex={0}
        supportLevel={1}
        onTileTap={vi.fn()}
      />,
    );

    const levelOneButtons = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
    const levelOneGrid = container.querySelector<HTMLElement>("[data-adaptive-density]");
    expect(levelOneGrid).toHaveAttribute("data-adaptive-density", "compact");
    expect(levelOneGrid?.style.gridTemplateColumns).toContain("repeat(4");

    rerender(
      <BoardTileGrid
        board={board!}
        pageIndex={0}
        supportLevel={3}
        onTileTap={vi.fn()}
      />,
    );

    const levelThreeButtons = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
    const levelThreeGrid = container.querySelector<HTMLElement>("[data-adaptive-density]");
    expect(levelThreeGrid).toHaveAttribute("data-adaptive-density", "spacious");
    expect(levelThreeGrid?.style.gridTemplateColumns).toContain("repeat(2");
    expect(levelThreeButtons).toEqual(levelOneButtons);
  });
});
