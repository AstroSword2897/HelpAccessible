import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { TalkSupportRow } from "./TalkSupportRow";

/**
 * The six support words are the fastest way for a child to say Help, Break, Stop, No, More time or
 * All done, so each is a large target: 72px, the Fast Support size these words came from
 * (docs/PLAY_COMM_PRODUCTION_AUDIT.md, --touch-support), above the 64px child minimum.
 */
describe("TalkSupportRow", () => {
  it("every support word is a named button at least 72px in both directions", () => {
    render(<TalkSupportRow disabled={false} onSelect={vi.fn()} />);
    const buttons = within(screen.getByRole("group", { name: "Say it fast" })).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Help", "Break", "Stop", "No", "More time", "All done"]);
    for (const button of buttons) {
      expect(button.style.minHeight, button.textContent ?? "").toBe("72px");
      expect(button.style.minWidth, button.textContent ?? "").toBe("72px");
    }
  });
});
