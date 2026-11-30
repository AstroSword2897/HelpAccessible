/**
 * Child Progress page (owner decision 2026-10-27): replaces "Adaptive Engine" for caregivers. Each area says, in one
 * plain sentence, how this week compares with last week, why it matters, and shows the 4 weeks behind it.
 */
import React from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import Progress from "./Progress";
import { server } from "../../../../test/setup";

// jsdom has no ResizeObserver; recharts' ResponsiveContainer needs one to mount.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={qc}>
        <Router>{children}</Router>
      </QueryClientProvider>
    );
  };
}

const WEEKS = [
  { weekStart: "2026-09-29", weekEnd: "2026-10-06" },
  { weekStart: "2026-10-06", weekEnd: "2026-10-13" },
  { weekStart: "2026-10-13", weekEnd: "2026-10-20" },
  { weekStart: "2026-10-20", weekEnd: "2026-10-27" },
];

const outcomes = {
  schemaVersion: "1.0.0",
  childId: 1,
  windowDays: 28,
  computedAt: "2026-10-27T12:00:00.000Z",
  adherence7d: { completedCount: 0, recommendedCount: 0, rate: 0, byIntervention: {}, dataQualityNote: null },
  frequencyTrend: {
    weeks: WEEKS.map((w, i) => ({ ...w, abcCount: [2, 4, 6, 3][i], highCount: [0, 1, 2, 1][i] })),
    direction: "falling",
    slopeEventsPerWeek: -1,
    sufficientData: true,
  },
  regulationTrend: {
    weeks: WEEKS.map((w, i) => ({ ...w, enterCount: [0, 1, 5, 2][i], exitCount: [0, 1, 5, 2][i], completedExitRate: null })),
    direction: "stable",
    sufficientData: true,
  },
  recentCompletions: [],
  activePatternCount: 0,
  escalatedInterventionIds: [],
};

const tabletEvent = (eventType: string, occurredAt: string, id: number) => ({
  id,
  childId: 1,
  clientEventId: `e-${id}`,
  eventType,
  payload: {},
  occurredAt,
  createdAt: occurredAt,
});

describe("Progress", () => {
  beforeEach(() => {
    localStorage.setItem("auxel_active_child_id", "1");
    server.use(
      http.get("/api/behavior/outcomes", () => HttpResponse.json(outcomes, { status: 200 })),
      http.get("/api/session-logs/daily-counts", () =>
        HttpResponse.json(
          [
            { day: "2026-10-14", count: 12 },
            { day: "2026-10-18", count: 9 },
            { day: "2026-10-21", count: 20 },
            { day: "2026-10-26", count: 14 },
          ],
          { status: 200 },
        ),
      ),
      http.get("/api/tablet/events", ({ request }) => {
        const type = new URL(request.url).searchParams.get("eventType");
        const rows: Record<string, ReturnType<typeof tabletEvent>[]> = {
          break_requested: [1, 2, 3].map((i) => tabletEvent("break_requested", `2026-10-2${i}T15:00:00.000Z`, i)),
          help_requested: [tabletEvent("help_requested", "2026-10-22T10:00:00.000Z", 10)],
          // What the child reported on the board: 2 this week, 1 last week.
          distress_reported: [
            tabletEvent("distress_reported", "2026-10-21T09:00:00.000Z", 20),
            tabletEvent("distress_reported", "2026-10-25T09:00:00.000Z", 21),
            tabletEvent("distress_reported", "2026-10-15T09:00:00.000Z", 22),
          ],
        };
        return HttpResponse.json(rows[type ?? ""] ?? [], { status: 200 });
      }),
      http.get("/api/behavior-events/patterns*", () =>
        HttpResponse.json(
          {
            childId: 1,
            computedAt: "2026-10-27T12:00:00.000Z",
            windowDays: 28,
            abcEventCount: 15,
            tabletEventCount: 0,
            severityCounts: { low: 0, medium: 11, high: 4 },
            weeklyAbcTrend: [],
            topAntecedents: [],
            topBehaviors: [],
            triggerLoops: [],
            topContextTags: [{ tag: "transition", count: 9, highSeverityCount: 3 }],
            tabletEngagement: { communicationTaps: 0, promptCompletions: 0, regulationRequests: 0, avgCommunicationsPerDay: null },
            recoveryMinutesMedian: null,
            detectedPatterns: [],
            insights: [],
            // #278 made measurementQuality part of the patterns response; the page's schema check needs it.
            measurementQuality: {
              status: "sufficient",
              analysisPeriod: "intervention",
              abstentionReasons: [],
              baselineObservationCount: 0,
              interventionObservationCount: 15,
              excludedBaselineObservationCount: 0,
              baselineComparison: "unavailable",
              skillStateUse: "context_only",
              promptLevelObservations: { full: 0, partial: 0, gesture: 0, independent: 0, unknown: 0 },
            },
          },
          { status: 200 },
        ),
      ),
    );
  });

  it("says, per area, how this week compares with last week, and why it matters", async () => {
    render(<Progress />, { wrapper: createWrapper() });
    expect(await screen.findByRole("heading", { name: "Progress for My child" })).toBeInTheDocument();
    expect(await screen.findByText("My child used Talk 34 times this week, up from 21 last week.")).toBeInTheDocument();
    expect(
      screen.getByText("You logged 3 hard moments this week, down from 6 last week. 1 of them was high intensity."),
    ).toBeInTheDocument();
    expect(screen.getByText("Most often tagged: transition.")).toBeInTheDocument();
    // 2026-10-28: hard moments the child reported on the board count too (V1-3 §3).
    expect(
      await screen.findByText("On the tablet, My child said they were upset or hurting 2 times this week, up from 1 last week."),
    ).toBeInTheDocument();
    expect(screen.getByText("This counts what you logged, not everything that happened.")).toBeInTheDocument();
    expect(screen.getByText("My child used the calm break 2 times this week, down from 5 last week.")).toBeInTheDocument();
    expect(
      await screen.findByText("This week My child asked for a break 3 times, and asked for help 1 time."),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/^Why it matters:/)).toHaveLength(4);
  });

  it("names each number's source, window and counting rule from the shared definitions (package 5)", async () => {
    render(<Progress />, { wrapper: createWrapper() });
    await screen.findByText("My child used Talk 34 times this week, up from 21 last week.");
    expect(screen.getByText("From the child's tablet · by week, last 4 weeks · each tap counted")).toBeInTheDocument();
    expect(screen.getByText(/^From moments you logged · by week, last 4 weeks · each entry counted/)).toBeInTheDocument();
    expect(screen.getByText("From the child's tablet · by week, last 4 weeks · one per break")).toBeInTheDocument();
    expect(screen.getByText("From the child's tablet · by week, last 4 weeks · each request counted")).toBeInTheDocument();
  });

  it("each chart has a text description with every week's number", async () => {
    render(<Progress />, { wrapper: createWrapper() });
    expect(
      await screen.findByRole("img", {
        name: "Hard moments per week, logged and said on the tablet: Sep 29: 2, Oct 6: 4, Oct 13: 7, Oct 20: 5",
      }),
    ).toBeInTheDocument();
  });

  it("uses no engine terms or internal codes", async () => {
    render(<Progress />, { wrapper: createWrapper() });
    await screen.findByText(/used Talk/);
    expect(document.body.textContent).not.toMatch(/adherence|regulation|antecedent|landscape|contract|[A-Z]{2,}_[A-Z]/i);
  });

  it("when progress can't load, it says so and shows no numbers", async () => {
    server.use(http.get("/api/behavior/outcomes", () => HttpResponse.json({ message: "x" }, { status: 500 })));
    render(<Progress />, { wrapper: createWrapper() });
    // The outcomes hook retries once before reporting the error.
    expect(
      await screen.findByText("Progress couldn't load. Try again in a moment.", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/used Talk|You logged|calm break|asked for/)).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });
});
