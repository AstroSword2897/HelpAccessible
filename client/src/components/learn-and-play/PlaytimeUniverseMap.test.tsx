import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PlaytimeUniverseMap } from "./PlaytimeUniverseMap";

describe("PlaytimeUniverseMap", () => {
  it("renders both locations by name", () => {
    render(
      <PlaytimeUniverseMap
        locationStates={{ train_station: "playable", dino_dig: "unavailable" }}
        countsByLocation={{ train_station: 1, dino_dig: 0 }}
        onSelectLocation={vi.fn()}
      />,
    );
    expect(screen.getByText("Train Station")).toBeInTheDocument();
    expect(screen.getByText("Dino Dig")).toBeInTheDocument();
  });

  it("a playable location is clickable and calls onSelectLocation", () => {
    const onSelectLocation = vi.fn();
    render(
      <PlaytimeUniverseMap
        locationStates={{ train_station: "playable", dino_dig: "unavailable" }}
        countsByLocation={{}}
        onSelectLocation={onSelectLocation}
      />,
    );
    fireEvent.click(screen.getByTestId("world-location-train_station"));
    expect(onSelectLocation).toHaveBeenCalledWith("train_station");
  });

  it("a locked-with-progress location shows a progress hint and is not clickable", () => {
    const onSelectLocation = vi.fn();
    render(
      <PlaytimeUniverseMap
        locationStates={{ train_station: "playable", dino_dig: "locked-with-progress" }}
        countsByLocation={{ train_station: 1, dino_dig: 1 }}
        onSelectLocation={onSelectLocation}
      />,
    );
    const card = screen.getByTestId("world-location-dino_dig");
    expect(card).toBeDisabled();
    expect(screen.getByText("1 more to go")).toBeInTheDocument();
    fireEvent.click(card);
    expect(onSelectLocation).not.toHaveBeenCalled();
  });

  it("an unavailable location shows no progress hint and is not clickable", () => {
    const onSelectLocation = vi.fn();
    render(
      <PlaytimeUniverseMap
        locationStates={{ train_station: "playable", dino_dig: "unavailable" }}
        countsByLocation={{ train_station: 1, dino_dig: 1 }}
        onSelectLocation={onSelectLocation}
      />,
    );
    const card = screen.getByTestId("world-location-dino_dig");
    expect(card).toBeDisabled();
    expect(screen.getByText("Not available yet")).toBeInTheDocument();
    expect(screen.queryByText(/more to go/)).not.toBeInTheDocument();
    fireEvent.click(card);
    expect(onSelectLocation).not.toHaveBeenCalled();
  });
});
