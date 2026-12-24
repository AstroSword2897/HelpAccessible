/**
 * docs/UI_REFRESH.md "Scaling to the window size": with uiRefresh on, Talk uses two columns on landscape windows at
 * least 1024px wide (controls left, tiles and message bar right) and one column otherwise. Every control keeps its
 * name and its tap.
 */
import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAacBoard } from "@shared/communicationBoards";

const state = vi.hoisted(() => ({ uiRefresh: true }));
vi.mock("@/lib/uiRefreshFlag", () => ({ isUiRefreshEnabled: () => state.uiRefresh }));

import { TalkModePanel } from "./TalkModePanel";
import { tabletHeaderClassName } from "./tabletHeader";

const LANDSCAPE = "[@media(min-width:1024px)_and_(orientation:landscape)]";

function renderTalk(boardId = "alphabet") {
  const board = getAacBoard(boardId)!;
  const onTileTap = vi.fn();
  const onSupportWord = vi.fn();
  const view = render(
    <TalkModePanel
      reduceMotion
      enabledBoardIds={[board.id]}
      activeBoardId={board.id}
      activeBoard={board}
      boardPageIndex={0}
      messageBuffer="HI"
      isBusy={false}
      childId={1}
      pronunciationReview={null}
      onBoardChange={vi.fn()}
      onPageChange={vi.fn()}
      onTileTap={onTileTap}
      onSupportWord={onSupportWord}
      onPainCompose={vi.fn()}
      onClearMessage={vi.fn()}
      onSpaceMessage={vi.fn()}
      onSpeakMessage={vi.fn()}
      onPronunciationDismiss={vi.fn()}
      onPronunciationSaved={vi.fn()}
    />,
  );
  return { ...view, onTileTap, onSupportWord };
}

beforeEach(() => {
  state.uiRefresh = true;
});

describe("Talk layout with uiRefresh on", () => {
  it("splits into a controls column and a board column, two columns only on wide landscape windows", () => {
    const { container } = renderTalk();
    const panel = container.querySelector("[data-talk-layout='responsive']") as HTMLElement;
    expect(panel).not.toBeNull();
    expect(panel.className.split(/\s+/)).toContain(`${LANDSCAPE}:grid`);
    expect(panel.className).toContain(`${LANDSCAPE}:grid-cols-`);

    const controls = panel.querySelector("[data-talk-controls]") as HTMLElement;
    const board = panel.querySelector("[data-talk-board]") as HTMLElement;
    expect(within(controls).getByTestId("talk-support-row")).toBeInTheDocument();
    expect(within(board).getByRole("button", { name: "A" })).toBeInTheDocument();
    expect(within(board).getByRole("button", { name: /speak/i })).toBeInTheDocument();
    // The controls column scrolls on its own in landscape, so the board column keeps its full height.
    expect(controls.className).toContain(`${LANDSCAPE}:overflow-y-auto`);
  });

  it("keeps the message bar on screen: it sticks to the bottom", () => {
    const { container } = renderTalk();
    const bar = container.querySelector("[data-message-chip]")!.parentElement!;
    expect(bar).toHaveClass("sticky", "bottom-0", "flex-wrap");
    // On phones the message takes a full row above Clear and Speak instead of being squeezed.
    expect(container.querySelector("[data-message-chip]")).toHaveClass("basis-full", "sm:basis-0");
  });

  it("every control keeps its name and fires on the same click", () => {
    const { onTileTap, onSupportWord } = renderTalk();
    fireEvent.click(screen.getByRole("button", { name: "A" }));
    expect(onTileTap).toHaveBeenCalledTimes(1);
    const help = within(screen.getByTestId("talk-support-row")).getAllByRole("button")[0]!;
    fireEvent.click(help);
    expect(onSupportWord).toHaveBeenCalledTimes(1);
  });
});

describe("Talk layout with uiRefresh off", () => {
  it("is the existing single column, with no responsive markers", () => {
    state.uiRefresh = false;
    const { container } = renderTalk();
    expect(container.querySelector("[data-talk-layout]")).toBeNull();
    expect(container.querySelector("[data-talk-controls]")).toBeNull();
    expect(container.innerHTML).not.toContain("orientation:landscape");
  });
});

describe("tablet header", () => {
  const ORIGINAL =
    "h-20 bg-white/85 backdrop-blur-md border-b border-sky-100/80 shadow-sm flex items-center justify-between px-6 z-20";

  it("flag off: exactly the original classes", () => {
    expect(tabletHeaderClassName(false)).toBe(ORIGINAL);
  });

  it("flag on: wraps on narrow windows instead of pushing buttons off screen", () => {
    const cls = tabletHeaderClassName(true).split(/\s+/);
    expect(cls).toContain("flex-wrap");
    expect(cls).toContain("min-h-20");
    // Without shrink-0 the wrapped header is squeezed back to 80px and its second row covers the page.
    expect(cls).toContain("shrink-0");
    expect(cls).not.toContain("h-20");
  });
});
