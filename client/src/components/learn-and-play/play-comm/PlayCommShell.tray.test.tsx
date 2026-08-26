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
});
