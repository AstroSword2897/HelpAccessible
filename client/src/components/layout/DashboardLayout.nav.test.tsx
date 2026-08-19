import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Router } from "wouter";

const isLearnAndPlayUiEnabled = vi.hoisted(() => vi.fn(() => false));

vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => isLearnAndPlayUiEnabled(),
}));

import { DashboardLayout, isNavActive } from "./DashboardLayout";

function renderLayout() {
  return render(
    <Router>
      <DashboardLayout>
        <div>Dashboard content</div>
      </DashboardLayout>
    </Router>,
  );
}

const hidden = { hidden: true } as const;

describe("isNavActive", () => {
  it("highlights exact Learn & Play path", () => {
    expect(isNavActive("/dashboard/learn-and-play", "/dashboard/learn-and-play")).toBe(true);
  });

  it("highlights nested Learn & Play therapist and routines routes", () => {
    expect(isNavActive("/dashboard/learn-and-play/therapist", "/dashboard/learn-and-play")).toBe(
      true,
    );
    expect(isNavActive("/dashboard/learn-and-play/routines", "/dashboard/learn-and-play")).toBe(
      true,
    );
  });

  it("does not highlight sibling dashboard routes", () => {
    expect(isNavActive("/dashboard/analytics", "/dashboard/learn-and-play")).toBe(false);
    expect(isNavActive("/dashboard", "/dashboard/learn-and-play")).toBe(false);
  });

  it("treats Overview as exact-only", () => {
    expect(isNavActive("/dashboard", "/dashboard")).toBe(true);
    expect(isNavActive("/dashboard/learn-and-play", "/dashboard")).toBe(false);
  });
});

describe("DashboardLayout Learn & Play nav", () => {
  beforeEach(() => {
    isLearnAndPlayUiEnabled.mockReset();
  });

  it("hides the Learn & Play nav link when the UI flag is off", () => {
    isLearnAndPlayUiEnabled.mockReturnValue(false);
    renderLayout();

    expect(screen.getByRole("link", { name: /^Overview$/, ...hidden })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Learn & Play$/, ...hidden })).not.toBeInTheDocument();
  });

  it("shows the Learn & Play nav link when the UI flag is on", () => {
    isLearnAndPlayUiEnabled.mockReturnValue(true);
    renderLayout();

    expect(screen.getByRole("link", { name: /^Learn & Play$/, ...hidden })).toHaveAttribute(
      "href",
      "/dashboard/learn-and-play",
    );
    expect(screen.getByRole("link", { name: /^Overview$/, ...hidden })).toBeInTheDocument();
  });
});
