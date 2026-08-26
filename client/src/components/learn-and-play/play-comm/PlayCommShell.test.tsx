import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PlayCommShell } from "./PlayCommShell";

describe("PlayCommShell slots", () => {
  it("renders compose and Core 40 slots when provided", () => {
    render(
      <PlayCommShell
        hideTrays
        composeSlot={<div data-testid="communication-composer">compose</div>}
        core40Slot={<div data-testid="core40-drawer">core</div>}
      >
        <div>galaxy</div>
      </PlayCommShell>,
    );
    expect(screen.getByText("galaxy")).toBeInTheDocument();
    expect(screen.getByTestId("communication-composer")).toBeInTheDocument();
    expect(screen.getByTestId("core40-drawer")).toBeInTheDocument();
  });

  it("renders children without compose slots when none are passed", () => {
    render(
      <PlayCommShell hideTrays>
        <div>galaxy-only</div>
      </PlayCommShell>,
    );
    expect(screen.getByText("galaxy-only")).toBeInTheDocument();
    expect(screen.queryByTestId("communication-composer")).toBeNull();
    expect(screen.queryByTestId("core40-drawer")).toBeNull();
  });
});
