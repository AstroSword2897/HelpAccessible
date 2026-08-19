import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Router } from "wouter";
import { LearnAndPlayUnavailable } from "./LearnAndPlayUnavailable";

const hidden = { hidden: true } as const;

describe("LearnAndPlayUnavailable", () => {
  it("shows feature-off copy inside dashboard chrome", () => {
    render(
      <Router>
        <LearnAndPlayUnavailable variant="dashboard" />
      </Router>,
    );

    expect(
      screen.getByRole("heading", { name: /Learn & Play is not available/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/stored durably/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Overview$/, ...hidden })).toBeInTheDocument();
  });

  it("shows the same heading on Play URLs without dashboard chrome", () => {
    render(<LearnAndPlayUnavailable variant="play" />);

    expect(
      screen.getByRole("heading", { name: /Learn & Play is not available/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/stored durably/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Overview$/, ...hidden })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Launch Tablet/i, ...hidden })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Launch Play/i, ...hidden })).not.toBeInTheDocument();
  });
});
