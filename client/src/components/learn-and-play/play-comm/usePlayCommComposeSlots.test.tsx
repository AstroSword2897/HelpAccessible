import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { applyQuietMode } from "@shared/learn-and-play/play-comm";
import { usePlayCommComposeSlots } from "./usePlayCommComposeSlots";

function Harness({
  enabled,
  top12,
}: {
  enabled: boolean;
  top12?: boolean;
}) {
  const { composeSlot, core40Slot } = usePlayCommComposeSlots({
    childId: "7",
    sessionId: "sess",
    enabled,
    quietModeDelta: top12 ? applyQuietMode("b1") : null,
  });
  return (
    <div>
      <div data-testid="compose-host">{composeSlot}</div>
      <div data-testid="core40-host">{core40Slot}</div>
    </div>
  );
}

describe("usePlayCommComposeSlots", () => {
  it("with LAP compose enabled, mounts composer and Core 40", async () => {
    render(<Harness enabled />);
    await screen.findByTestId("communication-composer");
    expect(screen.getByTestId("core40-drawer")).toBeInTheDocument();
  });

  it("with compose disabled, renders no compose slots", () => {
    render(<Harness enabled={false} />);
    expect(screen.queryByTestId("communication-composer")).toBeNull();
    expect(screen.queryByTestId("core40-drawer")).toBeNull();
  });

  it("passes top12Only into the drawer when Quiet Mode uses top12", async () => {
    render(<Harness enabled top12 />);
    await screen.findByTestId("core40-drawer");
    await waitFor(() => {
      expect(screen.getAllByRole("button").filter((b) => b.getAttribute("data-symbol-id"))).toHaveLength(
        12,
      );
    });
  });
});
