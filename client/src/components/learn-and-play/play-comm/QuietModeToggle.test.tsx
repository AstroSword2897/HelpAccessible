import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QuietModeToggle } from "./QuietModeToggle";

describe("QuietModeToggle", () => {
  it("readOnly shows a calm mode indicator instead of a toggle", () => {
    render(<QuietModeToggle active readOnly onToggle={vi.fn()} />);
    expect(screen.getByTestId("quiet-mode-indicator")).toHaveTextContent("Calm mode");
    expect(screen.queryByTestId("quiet-mode-toggle")).toBeNull();
  });

  it("reports pressed state and fires onToggle", () => {
    const onToggle = vi.fn();
    const { rerender } = render(<QuietModeToggle active={false} onToggle={onToggle} />);
    const btn = screen.getByTestId("quiet-mode-toggle");
    expect(btn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(<QuietModeToggle active onToggle={onToggle} />);
    expect(screen.getByTestId("quiet-mode-toggle")).toHaveAttribute("aria-pressed", "true");
  });
});
