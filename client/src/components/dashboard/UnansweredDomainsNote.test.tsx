import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { UnansweredDomainsNote } from "./UnansweredDomainsNote";

// ADP-2 §3.2: "mark it for review later".
describe("UnansweredDomainsNote", () => {
  it("names the domains not answered yet and says the app does not use them", () => {
    render(<UnansweredDomainsNote domainScores={{ communication: 2, social: 0, adaptive: 2 }} />);
    const note = screen.getByRole("note");
    expect(note).toHaveTextContent("Not answered yet: Social, Play.");
    expect(note).toHaveTextContent("The app does not use these areas until they are answered.");
  });

  it("renders nothing when every assessed domain is answered", () => {
    const { container } = render(
      <UnansweredDomainsNote domainScores={{ communication: 2, social: 1, adaptive: 2, play: 3 }} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
