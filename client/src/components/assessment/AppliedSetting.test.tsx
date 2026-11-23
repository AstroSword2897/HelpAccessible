// Package 5 (F-06): recommended, applied and status are three values; a failed update reads "Not applied".
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { applicationStatus } from "@/lib/assessmentApplication";
import { AppliedSetting } from "./AppliedSetting";

describe("applicationStatus", () => {
  it("is applied when equal, applying while an update is in flight, otherwise not applied", () => {
    expect(applicationStatus(2, 2)).toBe("applied");
    expect(applicationStatus(2, 2, true)).toBe("applied");
    expect(applicationStatus(3, 2, true)).toBe("applying");
    expect(applicationStatus(3, 2)).toBe("not_applied");
    expect(applicationStatus(3, null)).toBe("not_applied");
  });
});

describe("AppliedSetting", () => {
  it("shows all three values and offers Apply only when not applied", () => {
    const onApply = vi.fn();
    render(<AppliedSetting recommended={3} applied={2} onApply={onApply} />);
    const group = screen.getByRole("group", { name: "Tablet complexity" });
    expect(within(group).getByText("Level 3")).toBeTruthy();
    expect(within(group).getByText("Level 2")).toBeTruthy();
    expect(within(group).getByText("Not applied")).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: "Apply Level 3 to the tablet" }));
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("has no Apply button once applied", () => {
    render(<AppliedSetting recommended={2} applied={2} onApply={vi.fn()} />);
    expect(screen.getByText("Applied")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
