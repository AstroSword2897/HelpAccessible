import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Router } from "wouter";
import { PlayModePanel } from "./PlayModePanel";

vi.mock("@/components/learn-and-play/PlayGalaxyView", () => ({
  PlayGalaxyView: () => <div data-testid="galaxy" />,
}));

const lap = { enabled: true };
vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => lap.enabled,
}));

const dispatch = vi.fn();
vi.mock("@/lib/learn-and-play/play-comm/dispatchFastSupport", () => ({
  dispatchFastSupport: (...args: unknown[]) => dispatch(...args),
}));

describe("PlayModePanel Fast Support tray", () => {
  beforeEach(() => {
    lap.enabled = true;
    dispatch.mockReset();
  });

  it("with LAP UI on, shows FastSupportTray instead of the Break/Stop strip", () => {
    render(
      <Router>
        <PlayModePanel
          reduceMotion
          childId={1}
          canStartGames
          onLearnerSupport={vi.fn()}
        />
      </Router>,
    );
    expect(screen.getByTestId("fast-support-tray")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /break/i }));
    expect(dispatch).toHaveBeenCalled();
  });

  it("with LAP UI off, keeps the legacy Break/Stop strip", () => {
    lap.enabled = false;
    const onLearnerSupport = vi.fn();
    render(
      <Router>
        <PlayModePanel
          reduceMotion
          childId={1}
          canStartGames
          onLearnerSupport={onLearnerSupport}
        />
      </Router>,
    );
    expect(screen.queryByTestId("fast-support-tray")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onLearnerSupport).toHaveBeenCalledWith("stop_requested");
  });
});
