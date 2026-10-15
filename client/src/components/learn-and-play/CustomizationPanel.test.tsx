import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CustomizationPanel } from "./CustomizationPanel";
import { CUSTOMIZATION_OPTION_IDS } from "@shared/learn-and-play/worldCustomization";

const ALL = CUSTOMIZATION_OPTION_IDS;

describe("CustomizationPanel", () => {
  it("renders nothing at all when the caregiver has allowed no options", () => {
    const { container } = render(
      <CustomizationPanel
        locationId="dino_dig"
        allowedOptionIds={[]}
        choices={{}}
        reducedMotion
        onChoose={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("offers only the options the caregiver allowed", () => {
    render(
      <CustomizationPanel
        locationId="dino_dig"
        allowedOptionIds={["dino_dig.pennant"]}
        choices={{}}
        reducedMotion
        onChoose={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByTestId("customization-dino_dig.pennant-blue")).toBeInTheDocument();
    expect(screen.queryByTestId("customization-dino_dig.crate_tag-green")).not.toBeInTheDocument();
  });

  it("never offers another location's options", () => {
    render(
      <CustomizationPanel
        locationId="dino_dig"
        allowedOptionIds={ALL}
        choices={{}}
        reducedMotion
        onChoose={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("customization-train_station.banner-teal")).not.toBeInTheDocument();
  });

  it("reports the chosen preset back to the caller", () => {
    const onChoose = vi.fn();
    render(
      <CustomizationPanel
        locationId="dino_dig"
        allowedOptionIds={ALL}
        choices={{}}
        reducedMotion
        onChoose={onChoose}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("customization-dino_dig.pennant-blue"));
    expect(onChoose).toHaveBeenCalledWith("dino_dig.pennant", "blue");
  });

  it("marks the current choice as pressed, so the child can see what they picked", () => {
    render(
      <CustomizationPanel
        locationId="dino_dig"
        allowedOptionIds={ALL}
        choices={{ "dino_dig.pennant": "yellow" }}
        reducedMotion
        onChoose={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByTestId("customization-dino_dig.pennant-yellow")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("customization-dino_dig.pennant-blue")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("every control is a real button with a touch-sized target and no free-text input", () => {
    const { container } = render(
      <CustomizationPanel
        locationId="train_station"
        allowedOptionIds={ALL}
        choices={{}}
        reducedMotion
        onChoose={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(container.querySelectorAll("input, textarea").length).toBe(0);
    const swatch = screen.getByTestId("customization-train_station.banner-teal");
    expect(swatch.tagName).toBe("BUTTON");
    expect(swatch).toHaveStyle({ minWidth: "64px", minHeight: "64px" });
  });

  it("closes from a labelled control", () => {
    const onClose = vi.fn();
    render(
      <CustomizationPanel
        locationId="dino_dig"
        allowedOptionIds={ALL}
        choices={{}}
        reducedMotion
        onChoose={vi.fn()}
        onClose={onClose}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Close Decorate" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
