import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QuietModeToggle } from "./QuietModeToggle";

describe("QuietModeToggle", () => {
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
