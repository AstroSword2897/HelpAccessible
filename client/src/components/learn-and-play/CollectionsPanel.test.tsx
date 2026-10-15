import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CollectionsPanel } from "./CollectionsPanel";

const BOTH: ("train_station" | "dino_dig")[] = ["train_station", "dino_dig"];

describe("CollectionsPanel", () => {
  it("shows an earned item by name and an unearned one as a placeholder", () => {
    render(
      <CollectionsPanel
        earnedItemIds={["dino_dig.ammonite"]}
        playableLocationIds={BOTH}
        onClose={vi.fn()}
      />,
    );

    const earned = screen.getByTestId("collection-item-dino_dig.ammonite");
    expect(earned).toHaveAttribute("data-earned", "true");
    expect(earned).toHaveTextContent("Ammonite");

    const unearned = screen.getByTestId("collection-item-dino_dig.sea_shell");
    expect(unearned).toHaveAttribute("data-earned", "false");
    expect(unearned).not.toHaveTextContent("Sea Shell");
  });

  it("names an unearned item only to screen readers, so nothing is spoiled visually", () => {
    render(
      <CollectionsPanel earnedItemIds={[]} playableLocationIds={BOTH} onClose={vi.fn()} />,
    );
    expect(screen.getAllByText("Not found yet").length).toBeGreaterThan(0);
  });

  it("never shows a score, a total or an x-of-y count", () => {
    const { container } = render(
      <CollectionsPanel
        earnedItemIds={["dino_dig.ammonite"]}
        playableLocationIds={BOTH}
        onClose={vi.fn()}
      />,
    );
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\d+\s*%/);
    expect(text).not.toMatch(/\d+\s*(of|\/)\s*\d+/i);
    expect(text).not.toMatch(/\bxp\b|points|streak|rank|level\s*\d/i);
  });

  it("hides collections for a location the child cannot currently visit", () => {
    render(
      <CollectionsPanel
        earnedItemIds={[]}
        playableLocationIds={["train_station"]}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByTestId("collection-train_station.train_cars")).toBeInTheDocument();
    expect(screen.queryByTestId("collection-dino_dig.museum")).not.toBeInTheDocument();
  });

  it("says something kind rather than nothing when no location is open yet", () => {
    render(<CollectionsPanel earnedItemIds={[]} playableLocationIds={[]} onClose={vi.fn()} />);
    expect(screen.getByTestId("collections-empty")).toBeInTheDocument();
  });

  it("closes from a real button", () => {
    const onClose = vi.fn();
    render(<CollectionsPanel earnedItemIds={[]} playableLocationIds={BOTH} onClose={onClose} />);
    fireEvent.click(screen.getByTestId("collections-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
