import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TalkSupportRow } from "./TalkSupportRow";

describe("TalkSupportRow", () => {
  it("keeps the six core words at least 72px at Level 1", () => {
    render(<TalkSupportRow disabled={false} supportLevel={1} onSelect={vi.fn()} />);
    const buttons = within(screen.getByRole("group", { name: "Say it fast" })).getAllByRole("button");

    expect(buttons.map((button) => button.textContent)).toEqual([
      "Help",
      "Break",
      "Stop",
      "No",
      "More time",
      "All done",
    ]);
    for (const button of buttons) {
      expect(button.style.minHeight, button.textContent ?? "").toBe("72px");
      expect(button.style.minWidth, button.textContent ?? "").toBe("72px");
    }
  });

  it("keeps every core support word and enlarges targets at Level 3", () => {
    const onSelect = vi.fn();
    render(<TalkSupportRow disabled={false} supportLevel={3} onSelect={onSelect} />);

    const row = screen.getByTestId("talk-support-row");
    const buttons = screen.getAllByRole("button");
    expect(row).toHaveAttribute("data-adaptive-support-level", "3");
    expect(buttons).toHaveLength(6);
    expect(buttons[0]).toHaveStyle({ minHeight: "88px", minWidth: "88px" });

    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
