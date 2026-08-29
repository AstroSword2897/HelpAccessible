import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Core40Drawer } from "./Core40Drawer";

describe("Core40Drawer", () => {
  it("mounts the static catalog and reports a tap", () => {
    const onSelectSymbol = vi.fn();
    render(<Core40Drawer onSelectSymbol={onSelectSymbol} />);
    expect(screen.getByTestId("core40-drawer")).toBeInTheDocument();
    const symbols = screen.getAllByRole("button").filter((b) => b.getAttribute("data-symbol-id"));
    expect(symbols).toHaveLength(40);
    fireEvent.click(screen.getByRole("button", { name: "Want" }));
    expect(onSelectSymbol).toHaveBeenCalledWith("want");
  });

  it("top12Only shows the highest-priority 12 symbols", () => {
    render(<Core40Drawer onSelectSymbol={vi.fn()} top12Only />);
    const symbols = screen.getAllByRole("button").filter((b) => b.getAttribute("data-symbol-id"));
    expect(symbols).toHaveLength(12);
    expect(symbols[0]).toHaveAttribute("data-symbol-id", "i");
  });
});
