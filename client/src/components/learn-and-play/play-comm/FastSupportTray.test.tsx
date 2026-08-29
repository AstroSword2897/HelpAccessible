import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DEFAULT_FAST_SUPPORT_TRAY } from "@shared/learn-and-play/play-comm";
import { FastSupportTray } from "./FastSupportTray";

describe("FastSupportTray", () => {
  it("renders default tray labels and reports the tapped item", () => {
    const onSelect = vi.fn();
    render(<FastSupportTray onSelect={onSelect} />);

    expect(screen.getByTestId("fast-support-tray")).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(DEFAULT_FAST_SUPPORT_TRAY.length);

    fireEvent.click(screen.getByRole("button", { name: DEFAULT_FAST_SUPPORT_TRAY[0]!.label }));
    expect(onSelect).toHaveBeenCalledWith(DEFAULT_FAST_SUPPORT_TRAY[0]);
  });
});
