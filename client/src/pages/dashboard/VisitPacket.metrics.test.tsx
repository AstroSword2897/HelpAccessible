// Consolidation package 5 (docs/behavior/REPORTING_AND_REVIEW.md §1.1-1.2): the Visit Packet's Talk number comes from
// the same daily counts and selector Progress uses, says its source and window, shows one Talk number, and separates
// the assessment's recommended complexity from the applied one.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { sumDailyCountsInWindow } from "@shared/metrics/metricDefinitions";

/** The server buckets by UTC day. */
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const talkDays = vi.hoisted(() => ({ value: [] as { day: string; count: number }[] }));

vi.mock("@/components/layout/DashboardLayout", () => ({ DashboardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("wouter", () => ({ Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/hooks/use-active-child", () => ({ useActiveChild: () => ({ activeChildId: 5, activeChild: { id: 5, name: "Kid" } }) }));
vi.mock("@/hooks/use-child-profile", () => ({ useChildProfile: () => ({ data: { id: 5, name: "Kid", complexityLevel: 1 }, isLoading: false }) }));
vi.mock("@/hooks/use-skill-assessment", () => ({
  useSkillAssessment: () => ({ data: { recommendedComplexity: 2, supportLevel: 2, domainScores: {}, completedAt: "2026-11-01T00:00:00.000Z" }, isLoading: false }),
}));
vi.mock("@/hooks/use-session-logs", () => ({
  // Two communication rows in the log page: the old tile showed 2, whatever the window held.
  useSessionLogs: () => ({
    data: [
      { id: 1, eventType: "communication", details: "more", createdAt: new Date().toISOString() },
      { id: 2, eventType: "communication", details: "help", createdAt: new Date().toISOString() },
    ],
    isLoading: false,
  }),
  useSessionLogDailyCounts: () => ({ data: talkDays.value }),
}));
vi.mock("@/hooks/use-behavior-patterns", () => ({
  useBehaviorPatterns: () => ({
    data: { windowDays: 28, abcEventCount: 4, severityCounts: { high: 1 }, triggerLoops: [], tabletEngagement: { communicationTaps: 77 }, insights: [] },
    isLoading: false,
  }),
}));
vi.mock("@/hooks/use-behavior-events", () => ({ useBehaviorEvents: () => ({ data: [], isLoading: false }) }));
vi.mock("@/hooks/use-tablet-events-list", () => ({ useTabletEventsList: () => ({ data: [] }) }));

import VisitPacket from "./VisitPacket";

describe("Visit Packet metrics (package 5)", () => {
  it("shows Talk uses over 28 days from the shared daily counts, with source and window", () => {
    talkDays.value = [
      { day: day(0), count: 3 },
      { day: day(10), count: 6 },
      { day: day(40), count: 100 }, // outside the window
    ];
    render(<VisitPacket />);
    const expected = sumDailyCountsInWindow(talkDays.value, 28);
    expect(expected).toBe(9);
    const tile = screen.getByText("Talk uses").parentElement as HTMLElement;
    expect(within(tile).getByText("9")).toBeTruthy();
    expect(within(tile).getByText("From the child's tablet · last 28 days · each tap counted")).toBeTruthy();
  });

  it("shows one Talk number (no second tap count from the pattern window)", () => {
    talkDays.value = [];
    render(<VisitPacket />);
    expect(screen.queryByText("Tablet comm. taps")).toBeNull();
    expect(screen.queryByText("77")).toBeNull();
    expect(screen.queryByText("Communication events")).toBeNull();
  });

  it("separates the assessment's recommendation from the applied setting", () => {
    render(<VisitPacket />);
    const group = screen.getByRole("group", { name: "Tablet complexity" });
    expect(within(group).getByText("Level 2")).toBeTruthy();
    expect(within(group).getByText("Level 1")).toBeTruthy();
    expect(within(group).getByText("Not applied")).toBeTruthy();
  });
});
