import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { supportLevelUi } from "@shared/adaptive/supportLevelUi";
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
