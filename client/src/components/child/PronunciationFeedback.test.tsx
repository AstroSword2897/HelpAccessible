import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PronunciationFeedback } from "./PronunciationFeedback";

describe("PronunciationFeedback", () => {
  it("Yes dismisses without opening fix form", () => {
    const onDismiss = vi.fn();
    render(
      <PronunciationFeedback
        childId={1}
        displayText="I need help"
        g2pTokens={["help"]}
        onDismiss={onDismiss}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Yes, pronunciation was correct/i }));
    expect(onDismiss).toHaveBeenCalled();
  });

  it("Fix opens form with spoken phrase and Back returns to prompt", () => {
    render(
      <PronunciationFeedback
        childId={1}
        displayText="epinephrine"
        g2pTokens={["epinephrine"]}
        onDismiss={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /No, fix pronunciation/i }));
    expect(screen.getByText(/Spoken phrase:/i)).toBeInTheDocument();
    expect(screen.getAllByText(/epinephrine/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /^Back$/i }));
    expect(screen.getByRole("button", { name: /Yes, pronunciation was correct/i })).toBeInTheDocument();
  });
});
