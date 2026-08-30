import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { applyQuietMode } from "@shared/learn-and-play/play-comm";
import { PlayCommShell } from "./PlayCommShell";

describe("PlayCommShell slots", () => {
  it("renders compose in the dock when provided", () => {
    render(
      <PlayCommShell
        hideTrays
        composeSlot={<div data-testid="communication-composer">compose</div>}
      >
        <div>galaxy</div>
      </PlayCommShell>,
    );
    expect(screen.getByText("galaxy")).toBeInTheDocument();
    expect(screen.getByTestId("communication-composer")).toBeInTheDocument();
  });

  it("renders children without compose slots when none are passed", () => {
    render(
      <PlayCommShell hideTrays>
        <div>galaxy-only</div>
      </PlayCommShell>,
    );
    expect(screen.getByText("galaxy-only")).toBeInTheDocument();
    expect(screen.queryByTestId("communication-composer")).toBeNull();
  });

  it("ALL_COMMUNICATION_REMAINS_AVAILABLE: compose stays mounted under Quiet Mode", () => {
    render(
      <PlayCommShell
        hideTrays
        quietModeDelta={applyQuietMode("b1")}
        composeSlot={<div data-testid="communication-composer">compose</div>}
      >
        <div>galaxy</div>
      </PlayCommShell>,
    );
    expect(screen.getByTestId("communication-composer")).toBeInTheDocument();
    expect(screen.getByText("galaxy")).toBeInTheDocument();
  });
});
