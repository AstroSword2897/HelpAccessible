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
function Harness({ scoped = false }: { scoped?: boolean }) {
  const [open, setOpen] = useState(false);
  const scope = scoped ? { "data-modal-scope": "" } : {};
  return (
    <div data-testid="app">
      <header>
        <button type="button">Header action</button>
      </header>
      <section {...scope}>
      <main data-testid="scene">
      <button type="button" onClick={() => setOpen(true)}>
        Decorate
      </button>
      <button type="button" data-testid="hotspot">
        Open activity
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
      </main>
      </section>
      <footer>
        <button type="button">Footer action</button>
      </footer>
    </div>
  );
}

function openPanel(scoped = false) {
  render(<Harness scoped={scoped} />);
  const opener = screen.getByRole("button", { name: "Decorate" });
  opener.focus();
  act(() => {
    fireEvent.click(opener);
  });
  return { opener, dialog: screen.getByRole("dialog", { name: "Decorate" }) };
}

const isInert = (el: Element) => el.hasAttribute("inert");

describe("CustomizationPanel makes the background inactive while it is open (review of #221)", () => {
  it("everything outside the dialog is inert, and nothing the dialog sits in is", () => {
    const { dialog } = openPanel();
    expect(isInert(screen.getByRole("banner", { hidden: true }))).toBe(true);
    expect(isInert(screen.getByRole("contentinfo", { hidden: true }))).toBe(true);
    expect(isInert(screen.getByTestId("hotspot"))).toBe(true);
    expect(isInert(screen.getByTestId("scene"))).toBe(false);
    expect(isInert(screen.getByTestId("app"))).toBe(false);
    expect(isInert(dialog)).toBe(false);
  });

  it("clears the inert marks when the dialog closes", () => {
    const { dialog } = openPanel();
    act(() => {
      fireEvent.keyDown(dialog, { key: "Escape" });
    });
    expect(document.querySelectorAll("[inert]")).toHaveLength(0);
  });

  it("leaves alone something that was already inert before the dialog opened", () => {
    render(
      <div>
        <div data-testid="already" {...{ inert: "" }}>
          <button type="button">Hidden by someone else</button>
        </div>
        <Harness />
      </div>,
    );
    const opener = screen.getByRole("button", { name: "Decorate" });
    act(() => {
      fireEvent.click(opener);
    });
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Close Decorate" }));
    });
    expect(isInert(screen.getByTestId("already"))).toBe(true);
    expect(document.querySelectorAll("[inert]")).toHaveLength(1);
  });

  it("gives focus back to the opener only after the background is usable again", () => {
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Decorate" });
    opener.focus();
    // A real browser refuses to focus an inert element, which jsdom does not model; record the state.
    let inertWhenFocused: boolean | null = null;
    const focus = opener.focus.bind(opener);
    opener.focus = () => {
      inertWhenFocused = isInert(opener);
      focus();
    };
    act(() => {
      fireEvent.click(opener);
    });
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Close Decorate" }));
    });
    expect(inertWhenFocused).toBe(false);
  });

  it("inside a modal scope, only the scope is made inactive: support controls outside it keep working", () => {
    // Talk and the support words must stay reachable while Decorate is open (review rule 1).
    const { dialog } = openPanel(true);
    const header = screen.getByRole("button", { name: "Header action" });
    expect(isInert(screen.getByRole("banner"))).toBe(false);
    expect(isInert(screen.getByRole("contentinfo"))).toBe(false);
    expect(isInert(screen.getByTestId("hotspot"))).toBe(true);
    act(() => {
      header.focus();
    });
    expect(document.activeElement).toBe(header);
    expect(dialog.contains(document.activeElement)).toBe(false);
  });

  it("brings focus back into the dialog if it lands outside (a WebView without inert)", () => {
    const { dialog } = openPanel();
    const outside = screen.getByTestId("hotspot");
    act(() => {
      outside.focus();
    });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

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
