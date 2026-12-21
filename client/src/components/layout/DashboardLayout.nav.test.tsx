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

  it("names the care section 'Care guidance', never 'Diagnose', and keeps its URL (docs/CAREGIVER_WORDING.md)", () => {
    renderLayout();
    expect(screen.getByRole("link", { name: /^Care guidance$/, ...hidden })).toHaveAttribute("href", "/dashboard/diagnose");
    expect(screen.queryByRole("link", { name: /Diagnose/, ...hidden })).not.toBeInTheDocument();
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

  // 3.10 / AUDIT-029: Playtime is off in V1, so no entry point to it may be offered.
  it("offers no 'Launch Play' entry point when the UI flag is off, while 'Launch Tablet' stays", () => {
    isLearnAndPlayUiEnabled.mockReturnValue(false);
    renderLayout();

    expect(screen.queryByRole("link", { name: /Launch Play/, ...hidden })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Launch Tablet/, ...hidden }).length).toBeGreaterThan(0);
  });

  it("offers 'Launch Play' when the UI flag is on", () => {
    isLearnAndPlayUiEnabled.mockReturnValue(true);
    renderLayout();

    expect(screen.getAllByRole("link", { name: /Launch Play/, ...hidden })[0]).toHaveAttribute("href", "/child?mode=games");
  });
});

// Owner decision 2026-10-27: caregivers get a plain progress page; the engine view leaves the menu (it stays in code).
describe("DashboardLayout Progress nav", () => {
  it("offers Progress and no Adaptive Engine entry", () => {
    isLearnAndPlayUiEnabled.mockReturnValue(false);
    renderLayout();
    expect(screen.getAllByRole("link", { name: /^Progress$/, ...hidden })[0]).toHaveAttribute("href", "/dashboard/progress");
    expect(screen.queryByRole("link", { name: /Adaptive Engine/, ...hidden })).not.toBeInTheDocument();
  });
});

describe("medical notice on every dashboard page (docs/legal/MEDICAL_NOTICE_AND_DELETION.md §1.1)", () => {
  it("the layout footer carries the full notice", () => {
    renderLayout();
    expect(screen.getByRole("complementary", { name: "Medical notice" })).toHaveTextContent("qualified professional");
  });
});


// Owner request 2026-12-08: the Test Inbox tab is gone, even in development builds (where it used to show).
describe("DashboardLayout Test Inbox", () => {
  it("offers no Test Inbox link in a development build, and keeps the other links", () => {
    expect(import.meta.env.DEV).toBe(true);
    isLearnAndPlayUiEnabled.mockReturnValue(false);
    renderLayout();
    expect(screen.queryByRole("link", { name: /Test Inbox/i, ...hidden })).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/dashboard/test-inbox"]')).toBeNull();
    expect(screen.getByRole("link", { name: /^Overview$/, ...hidden })).toBeInTheDocument();
  });
});
