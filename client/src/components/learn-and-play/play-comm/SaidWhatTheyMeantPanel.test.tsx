import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { computeGR } from "@shared/learn-and-play";
import { SAID_WHAT_THEY_MEANT_COMPOSITE_BLOCKLIST } from "@shared/learn-and-play/play-comm";
import { SaidWhatTheyMeantPanel } from "./SaidWhatTheyMeantPanel";

describe("SaidWhatTheyMeantPanel", () => {
  it("stays isolated from GR/SDI/LPI composites", () => {
    const grBefore = computeGR(null, null);
    render(<SaidWhatTheyMeantPanel childId={7} />);
    expect(screen.getByTestId("said-what-they-meant")).toHaveAttribute("data-isolated", "true");
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect(screen.getByTestId("said-what-they-meant-latest")).toHaveTextContent("Yes");
    const grAfter = computeGR(null, null);
    expect(grAfter).toEqual(grBefore);
    const text = screen.getByTestId("said-what-they-meant").textContent ?? "";
    for (const token of SAID_WHAT_THEY_MEANT_COMPOSITE_BLOCKLIST) {
      expect(text.includes(token)).toBe(false);
    }
  });
});
