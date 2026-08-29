import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { FunctionalSupportPlan } from "@shared/learn-and-play/play-comm";
import { SupportGridTakeover } from "./SupportGridTakeover";

function plan(count: number): FunctionalSupportPlan {
  const labels = ["Break", "Help", "More time", "Different way", "Quiet", "Space", "Stop", "Too much", "Hurts", "Someone"];
  return {
    id: "plan-1",
    childId: "1",
    context: "transition",
    label: "Transition",
    selectedBy: "caregiver",
    reviewedBy: ["caregiver"],
    reviewedAt: "2026-08-01T00:00:00.000Z",
    nextReviewAt: "2026-11-01T00:00:00.000Z",
    approvedResponses: labels.slice(0, count).map((label, i) => ({
      id: `r${i}`,
      label,
      enabledModalities: ["typed"],
      partnerResponse: `Acknowledge ${label}`,
      priority: i === 0 ? "primary" : "secondary",
    })),
    preventionSupports: [],
  };
}

describe("SupportGridTakeover", () => {
  it("renders 4–10 plan cells and shows an immediate checkmark", () => {
    const onSelect = vi.fn();
    render(<SupportGridTakeover plan={plan(4)} onSelect={onSelect} />);
    expect(screen.getByTestId("support-grid-takeover")).toBeInTheDocument();
    expect(screen.getAllByRole("button").filter((b) => b.getAttribute("data-response-id"))).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: /Break/ }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.getByText("✓")).toBeInTheDocument();
  });

  it("caps at 10 cells", () => {
    render(<SupportGridTakeover plan={plan(10)} onSelect={vi.fn()} />);
    expect(screen.getAllByRole("button").filter((b) => b.getAttribute("data-response-id"))).toHaveLength(10);
  });

  it("falls back to defaults when no plan is active", () => {
    render(<SupportGridTakeover onSelect={vi.fn()} />);
    const cells = screen.getAllByRole("button").filter((b) => b.getAttribute("data-response-id"));
    expect(cells.length).toBeGreaterThanOrEqual(4);
    expect(cells.length).toBeLessThanOrEqual(10);
    expect(screen.getByTestId("support-grid-takeover")).toHaveAttribute("data-context", "defaults");
  });

  it("allows multiple sequential taps", () => {
    const onSelect = vi.fn();
    render(<SupportGridTakeover plan={plan(4)} onSelect={onSelect} />);
    const cell = screen.getByRole("button", { name: /Help/ });
    fireEvent.click(cell);
    fireEvent.click(cell);
    fireEvent.click(screen.getByRole("button", { name: /Break/ }));
    expect(onSelect).toHaveBeenCalledTimes(3);
    expect(cell).toBeEnabled();
  });
});
