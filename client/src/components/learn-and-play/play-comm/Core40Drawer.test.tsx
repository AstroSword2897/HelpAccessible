import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CORE40_CATALOG } from "@shared/learn-and-play/play-comm";
import { Core40Drawer } from "./Core40Drawer";

describe("Core40Drawer", () => {
  it("mounts the full catalog and taps a symbol", () => {
    const onSelectSymbol = vi.fn();
    render(<Core40Drawer onSelectSymbol={onSelectSymbol} />);

    expect(screen.getByTestId("core40-drawer")).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(CORE40_CATALOG.length);

    fireEvent.click(screen.getByRole("button", { name: "Want" }));
    expect(onSelectSymbol).toHaveBeenCalledWith("want");
  });

  it("with top12Only, only the 12 highest-priority symbols render", () => {
    render(<Core40Drawer onSelectSymbol={vi.fn()} top12Only />);

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(12);

    const priorities = buttons.map((btn) => Number(btn.getAttribute("data-core-priority")));
    expect(priorities).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(screen.queryByRole("button", { name: "Break" })).toBeNull();
  });
});
