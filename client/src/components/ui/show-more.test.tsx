/** docs/design/READABLE_TEXT.md §5: longer explanations sit behind a real "Show more" button. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ShowMore } from "./show-more";

describe("ShowMore", () => {
  it("hides the detail until asked, then shows it and offers to fold it again", () => {
    render(<ShowMore>Extra detail here.</ShowMore>);
    const button = screen.getByRole("button", { name: "Show more" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Extra detail here.")).toBeNull();

    fireEvent.click(button);
    expect(screen.getByText("Extra detail here.")).toBeVisible();
    const less = screen.getByRole("button", { name: "Show less" });
    expect(less).toHaveAttribute("aria-expanded", "true");
    expect(less.getAttribute("aria-controls")).toBe(screen.getByText("Extra detail here.").closest("[id]")!.id);

    fireEvent.click(less);
    expect(screen.queryByText("Extra detail here.")).toBeNull();
  });

  it("accepts its own button words and can start open", () => {
    render(<ShowMore defaultOpen moreLabel="Why this helps" lessLabel="Hide why">Because.</ShowMore>);
    expect(screen.getByText("Because.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Hide why" })).toHaveAttribute("aria-expanded", "true");
  });

  it("is a type=button so it never submits a surrounding form", () => {
    render(<form><ShowMore>x</ShowMore></form>);
    expect(screen.getByRole("button", { name: "Show more" })).toHaveAttribute("type", "button");
  });
});
