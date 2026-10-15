import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocationEnvironment } from "./LocationEnvironment";

const completeMock = vi.fn().mockResolvedValue({
  starsTotal: 1,
  starsAwarded: 1,
  correct: true,
  helpLevel: "INDEPENDENT",
  didFade: false,
  levelUp: false,
  finalHelp: "INDEPENDENT",
  promptStepCount: 0,
  steppedDown: false,
});
vi.mock("@/services/learn-and-play/completeActivityTrial", () => ({
  completeActivityTrial: (...args: unknown[]) => completeMock(...args),
}));

const scheduleMock = vi.fn();
vi.mock("@/lib/learn-and-play/playtimeRum", () => ({
  schedulePlaytimeRum: (...args: unknown[]) => scheduleMock(...args),
}));

describe("LocationEnvironment", () => {
  beforeEach(() => {
    completeMock.mockClear();
    scheduleMock.mockClear();
  });

  it("renders every hotspot for the given location as a labeled button", () => {
    render(
      <LocationEnvironment
        locationId="train_station"
        childId={1}
        unlockedObjectIds={[]}
        sensoryControls={null}
        osReducedMotion={false}
      />,
    );
    expect(screen.getByTestId("hotspot-ticket_booth")).toBeInTheDocument();
    expect(screen.getByTestId("hotspot-board_the_train")).toBeInTheDocument();
    expect(screen.getByTestId("hotspot-departure_board")).toBeInTheDocument();
    expect(screen.getByTestId("hotspot-bench")).toBeInTheDocument();
  });

  it("tapping a hotspot opens its activity card", () => {
    render(
      <LocationEnvironment
        locationId="dino_dig"
        childId={1}
        unlockedObjectIds={[]}
        sensoryControls={null}
        osReducedMotion={false}
      />,
    );
    fireEvent.click(screen.getByTestId("hotspot-dig_site_a"));
    expect(screen.getByRole("dialog", { name: "Dig Site A" })).toBeInTheDocument();
  });

  it("completing a choice hotspot submits a trial with the location's theme and the hotspot's domain/subdomain", async () => {
    render(
      <LocationEnvironment
        locationId="train_station"
        childId={7}
        unlockedObjectIds={[]}
        sensoryControls={null}
        osReducedMotion={false}
      />,
    );
    fireEvent.click(screen.getByTestId("hotspot-ticket_booth"));
    fireEvent.click(screen.getByRole("button", { name: "Train Ticket" }));

    await waitFor(() => expect(completeMock).toHaveBeenCalled());
    expect(completeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        childId: 7,
        domainId: "play_leisure",
        subdomainId: "pl_leisure_choice",
        themeId: "train_station",
      }),
    );
  });

  it("completing an activity notifies the caller so world-state can refetch", async () => {
    const onActivityCompleted = vi.fn();
    render(
      <LocationEnvironment
        locationId="train_station"
        childId={1}
        unlockedObjectIds={[]}
        sensoryControls={null}
        osReducedMotion={false}
        onActivityCompleted={onActivityCompleted}
      />,
    );
    fireEvent.click(screen.getByTestId("hotspot-ticket_booth"));
    fireEvent.click(screen.getByRole("button", { name: "Train Ticket" }));
    await waitFor(() => expect(onActivityCompleted).toHaveBeenCalled());
  });

  it("re-opening the same hotspot rotates to a different prompt instead of repeating", async () => {
    render(
      <LocationEnvironment
        locationId="train_station"
        childId={1}
        unlockedObjectIds={[]}
        sensoryControls={null}
        osReducedMotion={false}
      />,
    );

    fireEvent.click(screen.getByTestId("hotspot-ticket_booth"));
    expect(screen.getByText("Which ticket goes to the train?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close Ticket Booth" }));

    fireEvent.click(screen.getByTestId("hotspot-ticket_booth"));
    await waitFor(() => {
      expect(screen.getByText("Who do you show your ticket to?")).toBeInTheDocument();
    });
    expect(screen.queryByText("Which ticket goes to the train?")).not.toBeInTheDocument();
  });

  it("an explore hotspot never submits a trial", () => {
    render(
      <LocationEnvironment
        locationId="train_station"
        childId={1}
        unlockedObjectIds={[]}
        sensoryControls={null}
        osReducedMotion={false}
      />,
    );
    fireEvent.click(screen.getByTestId("hotspot-bench"));
    fireEvent.click(screen.getByRole("button", { name: "Close Bench" }));
    expect(completeMock).not.toHaveBeenCalled();
  });

  it("a discovery reveal is play, not a trial: no submission, no stars", () => {
    const onActivityCompleted = vi.fn();
    render(
      <LocationEnvironment
        locationId="dino_dig"
        childId={1}
        unlockedObjectIds={[]}
        sensoryControls={null}
        osReducedMotion={false}
        onActivityCompleted={onActivityCompleted}
      />,
    );
    fireEvent.click(screen.getByTestId("hotspot-dig_site_a"));
    fireEvent.click(screen.getByRole("button", { name: "Dig here to see what you find." }));
    expect(screen.getByText("A fossil!")).toBeInTheDocument();
    expect(completeMock).not.toHaveBeenCalled();
    expect(onActivityCompleted).not.toHaveBeenCalled();
  });

  it("finishing an earning interaction reports the item id, and nothing else, to the caller", () => {
    const onItemEarned = vi.fn();
    render(
      <LocationEnvironment
        locationId="dino_dig"
        childId={1}
        unlockedObjectIds={[]}
        sensoryControls={null}
        osReducedMotion={false}
        onItemEarned={onItemEarned}
      />,
    );
    fireEvent.click(screen.getByTestId("hotspot-dig_site_a"));
    fireEvent.click(screen.getByRole("button", { name: "Dig here to see what you find." }));
    expect(onItemEarned).toHaveBeenCalledTimes(1);
    expect(onItemEarned.mock.calls[0]).toEqual(["dino_dig.ammonite"]);
  });

  it("an explore hotspot earns nothing", () => {
    const onItemEarned = vi.fn();
    render(
      <LocationEnvironment
        locationId="train_station"
        childId={1}
        unlockedObjectIds={[]}
        sensoryControls={null}
        osReducedMotion={false}
        onItemEarned={onItemEarned}
      />,
    );
    fireEvent.click(screen.getByTestId("hotspot-bench"));
    fireEvent.click(screen.getByRole("button", { name: "Close Bench" }));
    expect(onItemEarned).not.toHaveBeenCalled();
  });

  it("a solo ordering task records problem solving, not cooperative play", async () => {
    render(
      <LocationEnvironment
        locationId="train_station"
        childId={3}
        unlockedObjectIds={[]}
        sensoryControls={null}
        osReducedMotion={false}
      />,
    );
    fireEvent.click(screen.getByTestId("hotspot-board_the_train"));
    for (const step of ["Buy a ticket", "Wait on the platform", "Board the train"]) {
      fireEvent.click(screen.getByRole("button", { name: step }));
    }
    await waitFor(() => expect(completeMock).toHaveBeenCalled());
    expect(completeMock).toHaveBeenCalledWith(
      expect.objectContaining({ domainId: "learning", subdomainId: "lrn_problem_solve" }),
    );
  });

  it("tells the child when the activity could not be saved, and clears it on the next activity", async () => {
    completeMock.mockRejectedValueOnce(new Error("IndexedDB unavailable"));
    render(
      <LocationEnvironment
        locationId="train_station"
        childId={1}
        unlockedObjectIds={[]}
        sensoryControls={null}
        osReducedMotion={false}
      />,
    );
    fireEvent.click(screen.getByTestId("hotspot-ticket_booth"));
    fireEvent.click(screen.getByRole("button", { name: "Train Ticket" }));
    const status = await screen.findByTestId("activity-save-failed");
    expect(status).toHaveAttribute("role", "status");
    expect(status).toHaveTextContent("That one didn't save. Try it again.");

    fireEvent.click(screen.getByTestId("hotspot-bench"));
    expect(screen.queryByTestId("activity-save-failed")).not.toBeInTheDocument();
  });

  it("the activity card is capped to the scene height and scrolls instead of being clipped", () => {
    render(
      <LocationEnvironment
        locationId="train_station"
        childId={1}
        unlockedObjectIds={[]}
        sensoryControls={null}
        osReducedMotion={false}
      />,
    );
    fireEvent.click(screen.getByTestId("hotspot-departure_board"));
    const container = screen.getByTestId("embedded-activity-container");
    expect(container.className).toContain("max-h-[calc(100%-2rem)]");
    expect(container.className).toContain("overflow-y-auto");
  });

  it("while Decorate is open the scene is inactive, and the controls around the scene are not", async () => {
    render(
      <div>
        <button type="button">Help</button>
        <LocationEnvironment
          locationId="train_station"
          childId={1}
          unlockedObjectIds={[]}
          sensoryControls={null}
          osReducedMotion={false}
          customizationEnabled
          allowedCustomizationOptionIds={["train_station.banner"]}
          customizationChoices={{}}
          onCustomize={vi.fn()}
        />
      </div>,
    );
    fireEvent.click(screen.getByTestId("open-customization"));

    expect(screen.getByTestId("hotspot-ticket_booth").closest("[inert]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Help" }).closest("[inert]")).toBeNull();
    expect(screen.getByRole("dialog", { name: "Decorate" }).closest("[inert]")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Close Decorate" }));
    // The dialog leaves after its exit animation; the scene is usable again once it has.
    await waitFor(() => expect(document.querySelectorAll("[inert]")).toHaveLength(0));
  });
});
