import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ContinueDraftChip } from "./ContinueDraftChip";

describe("ContinueDraftChip", () => {
  it("is hidden when visible={false}", () => {
    render(<ContinueDraftChip visible={false} onContinue={vi.fn()} onDiscard={vi.fn()} />);
    expect(screen.queryByTestId("continue-draft-chip")).toBeNull();
  });

  it("fires Continue and Discard callbacks", () => {
    const onContinue = vi.fn();
    const onDiscard = vi.fn();
    render(<ContinueDraftChip visible onContinue={onContinue} onDiscard={onDiscard} />);

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));

    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });
});
