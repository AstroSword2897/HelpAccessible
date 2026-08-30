import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { REPAIR_ACTIONS, REPAIR_RIBBON_DISABLED } from "@shared/learn-and-play/play-comm";
import { RepairRibbon } from "./RepairRibbon";

describe("RepairRibbon", () => {
  it("renders the fixed 10 actions and is never disabled", () => {
    const onAction = vi.fn();
    render(<RepairRibbon onAction={onAction} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(10);
    expect(buttons.map((b) => b.textContent)).toEqual(REPAIR_ACTIONS.map((a) => a.copy));
    for (const button of buttons) {
      expect(button).not.toBeDisabled();
    }
    fireEvent.click(screen.getByRole("button", { name: "Not that" }));
    expect(onAction).toHaveBeenCalledWith("not_that");
  });

  it("exposes the exact 10 action ids and copy in fixed order", () => {
    expect(REPAIR_ACTIONS.map((a) => a.id)).toEqual([
      "not_that",
      "i_mean",
      "try_again",
      "show_choices",
      "more_time",
      "help_me_say_it",
      "i_dont_know",
      "i_need_quiet",
      "later",
      "stop",
    ]);
    expect(REPAIR_ACTIONS.map((a) => a.copy)).toEqual([
      "Not that",
      "I mean…",
      "Try again",
      "Show choices",
      "More time",
      "Help me say it",
      "I don't know",
      "I need quiet",
      "Later",
      "Stop",
    ]);
  });

  it("has no code path that can disable the ribbon", () => {
    expect(REPAIR_RIBBON_DISABLED).toBe(false);
    const src = readFileSync(
      join(process.cwd(), "client/src/components/learn-and-play/play-comm/RepairRibbon.tsx"),
      "utf8",
    );
    expect(src).toMatch(/disabled=\{REPAIR_RIBBON_DISABLED\}/);
    expect(src).not.toMatch(/disabled\?:|disabled = |disabled\}/);
  });
});
