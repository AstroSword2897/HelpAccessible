/** UI refresh Phase 3 (docs/UI_REFRESH.md): the message bar's look changes; its text, live region and buttons do not. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ uiRefresh: true }));
vi.mock("@/lib/uiRefreshFlag", () => ({ isUiRefreshEnabled: () => state.uiRefresh }));

import { MessageBar } from "./MessageBar";

function renderBar(flag: boolean, message = "HI") {
  state.uiRefresh = flag;
  const onSpeak = vi.fn();
  const onClear = vi.fn();
  const view = render(<MessageBar message={message} onSpeak={onSpeak} onClear={onClear} />);
  return { ...view, onSpeak, onClear };
}

describe("MessageBar (uiRefresh)", () => {
  it("flag on: the message sits in a Talk-coloured chip in the same live region", () => {
    const { container } = renderBar(true);
    const live = container.querySelector("[aria-live='polite']");
    expect(live).toHaveTextContent("HI");
    expect(live?.closest("[data-message-chip]")).not.toBeNull();
  });

  it("flag on: Clear and Speak keep their names, are tablet-size and fire on the same click", () => {
    const { onSpeak, onClear } = renderBar(true);
    const speak = screen.getByRole("button", { name: /speak/i });
    const clear = screen.getByRole("button", { name: /clear/i });
    expect(speak).toHaveClass("min-h-16");
    expect(clear).toHaveClass("min-h-16");
    fireEvent.click(speak);
    fireEvent.click(clear);
    expect(onSpeak).toHaveBeenCalledTimes(1);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("flag on: the empty prompt is still shown", () => {
    renderBar(true, "");
    expect(screen.getByText("Tap letters to build a message…")).toBeInTheDocument();
  });

  it("flag off: no chip and the existing small buttons", () => {
    const { container } = renderBar(false);
    expect(container.querySelector("[data-message-chip]")).toBeNull();
    expect(screen.getByRole("button", { name: /speak/i })).not.toHaveClass("min-h-16");
    expect(container.querySelector("[aria-live='polite']")).toHaveTextContent("HI");
  });
});
