import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { usePlayCommComposeSlots } from "./usePlayCommComposeSlots";

function Harness({ enabled = true }: { enabled?: boolean }) {
  const { composeSlot, aacShadowSlot } = usePlayCommComposeSlots({
    childId: "1",
    sessionId: "s1",
    enabled,
  });
  return (
    <>
      <div data-testid="compose-host">{composeSlot}</div>
      <div data-testid="shadow-host">{aacShadowSlot}</div>
    </>
  );
}

describe("usePlayCommComposeSlots", () => {
  it("does not render a compose tile-picker", () => {
    render(<Harness enabled />);
    expect(screen.queryByTestId("communication-composer")).toBeNull();
    expect(screen.queryByTestId("core40-drawer")).toBeNull();
    expect(screen.queryByTestId("continue-draft-chip")).toBeNull();
  });

  it("renders AAC shadow when enabled", () => {
    render(<Harness enabled />);
    expect(screen.getByTestId("aac-shadow-row")).toBeTruthy();
  });
});
