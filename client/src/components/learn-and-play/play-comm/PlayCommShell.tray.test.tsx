import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PlayCommShell } from "./PlayCommShell";

describe("PlayCommShell FastSupportTray", () => {
  it("delegates tray taps through FastSupportTray", () => {
    const onFastSupportAction = vi.fn();
    render(
      <PlayCommShell onFastSupportAction={onFastSupportAction}>
        <div>play</div>
      </PlayCommShell>,
    );
    expect(screen.getByTestId("fast-support-tray")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /break/i }));
    expect(onFastSupportAction).toHaveBeenCalled();
  });

  it("More words is not shown in the shell header (Core 40 is compose-only)", () => {
    render(
      <PlayCommShell
        hideTrays
        quietModeDelta={{
          visualDensity: "reduced",
          animationsEnabled: false,
          nonessentialAudio: "muted",
          touchTargetScale: 1.25,
          symbolSetSize: "top12",
          foregroundFunctionalSupport: true,
          moreWordsPathVisible: true,
          baselineSnapshotId: "b1",
        }}
        onMoreWords={() => undefined}
      >
        <div>play</div>
      </PlayCommShell>,
    );
    expect(screen.queryByTestId("more-words-path")).toBeNull();
  });
});
