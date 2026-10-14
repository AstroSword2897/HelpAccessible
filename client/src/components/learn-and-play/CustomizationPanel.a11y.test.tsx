import React, { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { CustomizationPanel } from "./CustomizationPanel";
import { CUSTOMIZATION_OPTION_IDS } from "@shared/learn-and-play/worldCustomization";

/**
 * The Decorate dialog behaves like a dialog for keyboard and switch users: focus moves in when it
 * opens, Tab stays inside, Escape closes it, and focus goes back to what opened it. Every target is
 * at least 64px (docs/PLAYTIME_ART_DIRECTION.md).
 */
function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Decorate
      </button>
      {open ? (
        <CustomizationPanel
          locationId="train_station"
          allowedOptionIds={CUSTOMIZATION_OPTION_IDS}
          choices={{}}
          reducedMotion
          onChoose={vi.fn()}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}

function openPanel() {
  render(<Harness />);
  const opener = screen.getByRole("button", { name: "Decorate" });
  opener.focus();
  act(() => {
    fireEvent.click(opener);
  });
  return { opener, dialog: screen.getByRole("dialog", { name: "Decorate" }) };
}

describe("CustomizationPanel accessibility", () => {
  it("is a modal dialog and the close control is at least 64px", () => {
    const { dialog } = openPanel();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const close = screen.getByRole("button", { name: "Close Decorate" });
    expect(close.style.minWidth).toBe("64px");
    expect(close.style.minHeight).toBe("64px");
  });

  it("moves focus into the dialog when it opens", () => {
    const { dialog } = openPanel();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("keeps Tab inside the dialog in both directions", () => {
    const { dialog } = openPanel();
    const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>("button"));
    const first = buttons[0];
    const last = buttons[buttons.length - 1];

    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(first);

    first.focus();
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("Escape closes it and focus returns to the control that opened it", () => {
    const { opener, dialog } = openPanel();
    act(() => {
      fireEvent.keyDown(dialog, { key: "Escape" });
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(opener);
  });

  it("closing with the close button also returns focus to the opener", () => {
    const { opener } = openPanel();
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Close Decorate" }));
    });
    expect(document.activeElement).toBe(opener);
  });
});
