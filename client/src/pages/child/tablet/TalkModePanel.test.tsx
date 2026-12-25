import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { supportLevelUi } from "@shared/adaptive/supportLevelUi";
import { getAacBoard } from "@shared/communicationBoards";
import { TalkModePanel } from "./TalkModePanel";

// INV-1 (Gate 3 owner review): Talk uses the support level only for presentation. With no level from the tablet it
// renders at the default and stays usable; every level keeps the six core words and their taps.
function renderTalk(props: Partial<React.ComponentProps<typeof TalkModePanel>> = {}) {
  const onSupportWord = vi.fn();
  render(
    <TalkModePanel
      reduceMotion
      enabledBoardIds={[]}
      activeBoardId=""
      activeBoard={undefined}
      boardPageIndex={0}
      messageBuffer=""
      isBusy={false}
      childId={1}
      pronunciationReview={null}
      onBoardChange={vi.fn()}
      onPageChange={vi.fn()}
      onTileTap={vi.fn()}
      onSupportWord={onSupportWord}
      onPainCompose={vi.fn()}
      onClearMessage={vi.fn()}
      onSpaceMessage={vi.fn()}
      onSpeakMessage={vi.fn()}
      onPronunciationDismiss={vi.fn()}
      onPronunciationSaved={vi.fn()}
      {...props}
    />,
  );
  return { onSupportWord };
}

describe("TalkModePanel and the adaptive level", () => {
  it("renders at the default level and stays usable when the tablet supplies no level", () => {
    const { onSupportWord } = renderTalk();
    const panel = screen.getByTestId("talk-support-row").closest("[data-adaptive-support-level]");
    expect(panel).toHaveAttribute("data-adaptive-support-level", "2");

    const row = within(screen.getByRole("group", { name: "Say it fast" }));
    fireEvent.click(row.getByRole("button", { name: "Help" }));
    expect(onSupportWord).toHaveBeenCalledTimes(1);
  });

  for (const level of [1, 2, 3]) {
    it(`keeps all six core words enabled at level ${level}`, () => {
      renderTalk({ assistanceUi: supportLevelUi(level) });
      const buttons = within(screen.getByRole("group", { name: "Say it fast" })).getAllByRole("button");
      expect(buttons).toHaveLength(6);
      for (const button of buttons) expect(button).toBeEnabled();
    });
  }
});

// V1-15 (docs/backlog/V1-15-typed-tiles.md): the child's typed tiles show on their board and say their words.
describe("TalkModePanel and typed tiles", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("shows a typed tile after the board's own first-page tiles, and a tap hands over a tile that says its words", async () => {
    const typedId = `custom-${"a".repeat(32)}`;
    const version = "c".repeat(64);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify([{ tileId: typedId, version, updatedAt: "now", boardId: "daily-activities", words: "Grandma's house" }]),
      { status: 200 },
    )));
    const onTileTap = vi.fn();
    const board = getAacBoard("daily-activities")!;
    renderTalk({ enabledBoardIds: ["daily-activities"], activeBoardId: "daily-activities", activeBoard: board, childId: 7, onTileTap });

    const tile = await screen.findByRole("button", { name: "Grandma's house" });
    const grid = tile.closest("[data-adaptive-density]") as HTMLElement;
    const tiles = within(grid).getAllByRole("button");
    expect(tiles).toHaveLength(board.hotspots.filter((t) => t.page === 0).length + 1);
    expect(tiles.at(-1)).toBe(tile);
    expect(tile.querySelector("img")?.getAttribute("src")).toBe(`/api/tile-icons/${typedId}/image?childId=7&v=${version}`);

    fireEvent.click(tile);
    expect(onTileTap).toHaveBeenCalledWith(expect.objectContaining({ tileId: typedId, page: 0, kind: "phrase", speak: "Grandma's house" }));
  });

  it("doesn't show a typed tile on another board", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify([{ tileId: `custom-${"a".repeat(32)}`, version: "c".repeat(64), updatedAt: "now", boardId: "feelings", words: "Grandma's house" }]),
      { status: 200 },
    )));
    const board = getAacBoard("daily-activities")!;
    renderTalk({ enabledBoardIds: ["daily-activities"], activeBoardId: "daily-activities", activeBoard: board, childId: 7 });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole("button", { name: "Grandma's house" })).toBeNull();
  });
});
