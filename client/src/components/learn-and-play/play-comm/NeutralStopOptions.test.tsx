import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NeutralStopOptions } from "./NeutralStopOptions";

describe("NeutralStopOptions", () => {
  it("is hidden when visible={false}", () => {
    render(<NeutralStopOptions visible={false} onChoose={vi.fn()} />);
    expect(screen.queryByTestId("neutral-stop-options")).toBeNull();
  });

  it("fires onChoose for Stay quietly without implying /support", () => {
    const onChoose = vi.fn();
    render(<NeutralStopOptions visible onChoose={onChoose} />);

    fireEvent.click(screen.getByRole("button", { name: "Stay quietly" }));
    expect(onChoose).toHaveBeenCalledWith("stay_quietly");
    fireEvent.click(screen.getByRole("button", { name: "Open support" }));
    expect(onChoose).toHaveBeenCalledWith("open_support");
  });
});
