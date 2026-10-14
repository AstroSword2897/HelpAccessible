import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { CollectionsPanel } from "./CollectionsPanel";

/**
 * Accessibility of the collection view (AU-PLAY-05; docs/PLAYTIME_ART_DIRECTION.md: targets
 * at least 64px, never colour-only meaning). Role- and name-based, like TrialCanvas.a11y.test.tsx.
 */
describe("CollectionsPanel accessibility", () => {
  const renderPanel = () =>
    render(
      <CollectionsPanel
        earnedItemIds={["dino_dig.ammonite"]}
        playableLocationIds={["train_station", "dino_dig"]}
        onClose={vi.fn()}
      />,
    );

  it("has one page heading and names every collection as a region", () => {
    renderPanel();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName("My Collection");

    const regions = screen.getAllByRole("region");
    expect(regions.length).toBeGreaterThan(0);
    for (const region of regions) {
      const heading = within(region).getByRole("heading", { level: 2 });
      expect(region).toHaveAccessibleName(heading.textContent ?? "");
    }
  });

  it("lists items as a list, and says found or not found in words, not only colour", () => {
    renderPanel();
    const museum = screen.getByTestId("collection-dino_dig.museum");
    const items = within(within(museum).getByRole("list")).getAllByRole("listitem");
    expect(items.length).toBeGreaterThan(1);
    expect(within(museum).getByText("Ammonite")).toBeInTheDocument();
    expect(within(museum).getAllByText("Not found yet").length).toBe(items.length - 1);
  });

  it("the Back button is a named button at least 64px in both directions", () => {
    renderPanel();
    const back = screen.getByRole("button", { name: "Back" });
    expect(back.style.minWidth).toBe("64px");
    expect(back.style.minHeight).toBe("64px");
  });
});
