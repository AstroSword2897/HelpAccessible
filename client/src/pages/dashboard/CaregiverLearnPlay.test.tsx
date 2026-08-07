import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/components/layout/DashboardLayout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
  useLocation: () => ["/dashboard/learn-and-play", vi.fn()],
}));

const useActiveChildMock = vi.fn();
vi.mock("@/hooks/use-active-child", () => ({
  useActiveChild: () => useActiveChildMock(),
}));

import CaregiverLearnPlay from "./CaregiverLearnPlay";

describe("CaregiverLearnPlay", () => {
  beforeEach(() => {
    useActiveChildMock.mockReset();
  });

  it("shows empty state when no active child is selected", () => {
    useActiveChildMock.mockReturnValue({ activeChildId: null });
    render(<CaregiverLearnPlay />);
    expect(
      screen.getByText(/Select an active child to view Learn & Play missions/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Capability snapshot/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("loads caregiver content with active child context", () => {
    useActiveChildMock.mockReturnValue({ activeChildId: 7 });
    render(<CaregiverLearnPlay />);
    expect(screen.getByText(/Capability snapshot/i)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Allow AI next-target suggestions/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Why this recommendation/i })).toBeInTheDocument();
  });

  it("Why This drawer cites growth target from mission", () => {
    useActiveChildMock.mockReturnValue({ activeChildId: 7 });
    render(<CaregiverLearnPlay />);
    fireEvent.click(screen.getByRole("button", { name: /Why this recommendation/i }));
    expect(screen.getByText(/Suggested next level for/i)).toBeInTheDocument();
    expect(screen.getByText(/one step above independence/i)).toBeInTheDocument();
    expect(screen.getByText(/nextTargetLevel/i)).toBeInTheDocument();
  });
});
