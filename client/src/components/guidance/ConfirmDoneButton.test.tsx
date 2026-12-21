/**
 * Owner request 2026-12-08 (docs/behavior/CAREGIVER_GUIDANCE.md, "Are you sure?" before Done): Done asks first, with a
 * check-mark Yes and an X No. Only Yes records; No, Escape and a pending request record nothing.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDoneButton } from "./ConfirmDoneButton";

const NAME = "Show what's coming before a change";

function setup(props: Partial<{ pending: boolean }> = {}) {
  const onConfirm = vi.fn();
  render(<ConfirmDoneButton itemName={NAME} onConfirm={onConfirm} pending={props.pending ?? false} />);
  return onConfirm;
}

const openQuestion = () => fireEvent.click(screen.getByRole("button", { name: "Done" }));

describe("ConfirmDoneButton", () => {
  it("asks 'Are you sure?' naming the idea, with a check-mark Yes and an X No, before recording anything", () => {
    const onConfirm = setup();
    openQuestion();
    const dialog = screen.getByRole("alertdialog", { name: "Are you sure?" });
    expect(within(dialog).getByText(`Mark “${NAME}” as done?`)).toBeTruthy();
    const yes = within(dialog).getByRole("button", { name: "Yes" });
    const no = within(dialog).getByRole("button", { name: "No" });
    expect(yes.querySelector("svg.lucide-check")).not.toBeNull();
    expect(no.querySelector("svg.lucide-x")).not.toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("Yes records the completion once and closes the question", () => {
    const onConfirm = setup();
    openQuestion();
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("No closes the question and records nothing", () => {
    const onConfirm = setup();
    openQuestion();
    fireEvent.click(screen.getByRole("button", { name: "No" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("Escape closes the question and records nothing", () => {
    const onConfirm = setup();
    openQuestion();
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("while a request is pending, Done stays focusable but asks nothing and records nothing", () => {
    const onConfirm = setup({ pending: true });
    const done = screen.getByRole("button", { name: "Done" });
    expect(done.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(done);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
