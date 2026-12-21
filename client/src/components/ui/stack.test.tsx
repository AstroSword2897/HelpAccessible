/** docs/design/READABLE_TEXT.md §5: three spacing steps, tight 8 px, block 16 px, section 32 px. */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Stack } from "./stack";

describe("Stack", () => {
  it.each([
    ["tight", "gap-2"],
    ["block", "gap-4"],
    ["section", "gap-8"],
  ] as const)("%s spacing is %s", (space, gap) => {
    render(<Stack space={space} data-testid="s">x</Stack>);
    const el = screen.getByTestId("s");
    expect(el.className).toContain("flex-col");
    expect(el.className.split(" ")).toContain(gap);
  });

  it("defaults to block spacing and keeps extra classes", () => {
    render(<Stack data-testid="s" className="mt-6">x</Stack>);
    expect(screen.getByTestId("s").className.split(" ")).toEqual(expect.arrayContaining(["gap-4", "mt-6"]));
  });

  it("can render as a semantic element", () => {
    render(<Stack as="section" data-testid="s">x</Stack>);
    expect(screen.getByTestId("s").tagName).toBe("SECTION");
  });
});
