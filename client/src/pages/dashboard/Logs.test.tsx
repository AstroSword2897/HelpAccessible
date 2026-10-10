import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import Logs from "./Logs";
import { server } from "../../../../test/setup";

vi.mock("@/components/layout/DashboardLayout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const useActiveChildMock = vi.fn();
vi.mock("@/hooks/use-active-child", () => ({
  useActiveChild: () => useActiveChildMock(),
}));

const useTabletEventsListMock = vi.fn();
vi.mock("@/hooks/use-tablet-events-list", () => ({
  useTabletEventsList: (...args: unknown[]) => useTabletEventsListMock(...args),
}));

function createWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={qc}>
        <Router>{children}</Router>
      </QueryClientProvider>
    );
  };
}

describe("Logs Activity page", () => {
  beforeEach(() => {
    useActiveChildMock.mockReturnValue({
      children: [{ id: 1, name: "Alex" }],
      activeChildId: 1,
      activeChild: { id: 1, name: "Alex" },
      setActiveChildId: vi.fn(),
    });

    useTabletEventsListMock.mockReturnValue({
      data: [
        {
          id: 1,
          childId: 1,
          clientEventId: "c1",
          eventType: "communication_tap",
          payload: { boardId: "feelings", text: "I feel happy", kind: "phrase" },
          occurredAt: "2026-05-28T15:02:00.000Z",
          receivedAt: "2026-05-28T15:02:01.000Z",
        },
        {
          id: 2,
          childId: 1,
          clientEventId: "c2",
          eventType: "mode_switch",
          payload: { mode: "prompts" },
          occurredAt: "2026-05-28T15:00:30.000Z",
          receivedAt: "2026-05-28T15:00:31.000Z",
        },
      ],
      isLoading: false,
    });

    server.use(
      http.get("/api/session-logs", () =>
        HttpResponse.json([
          {
            id: 10,
            childId: 1,
            eventType: "prompt_started",
            details: "Lesson started: Where is the cup?",
            isCorrect: null,
            responseTimeMs: null,
            createdAt: "2026-05-28T15:00:00.000Z",
          },
          {
            id: 11,
            childId: 1,
            eventType: "prompt_response",
            details: "Where is the cup? -> on the table",
            isCorrect: true,
            responseTimeMs: 1200,
            createdAt: "2026-05-28T15:01:00.000Z",
          },
          {
            id: 12,
            childId: 1,
            eventType: "communication",
            details: "Feelings: I feel happy",
            isCorrect: null,
            responseTimeMs: null,
            createdAt: "2026-05-28T15:02:00.000Z",
          },
        ]),
      ),
    );
  });

  it("shows plain-language activity labels instead of raw event types as titles", async () => {
    render(<Logs />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText("Started a Learn lesson")).toBeInTheDocument();
    });
    expect(screen.getByText("Answered a Learn question")).toBeInTheDocument();
    expect(screen.getByText("Said something on Talk")).toBeInTheDocument();
    expect(screen.queryByText(/^prompt_started$/)).not.toBeInTheDocument();
  });

  it("shows response time and outcome detail when present", async () => {
    render(<Logs />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText("Got it right")).toBeInTheDocument();
    });
    expect(screen.getByText("1.2s to respond")).toBeInTheDocument();
    expect(screen.getByText(/What Alex said on Talk/i)).toBeInTheDocument();
  });

  it("shows richer recent tablet activity and filters Learn rows", async () => {
    render(<Logs />, { wrapper: createWrapper() });

    expect(screen.getByText("Recent tablet activity")).toBeInTheDocument();
    expect(screen.getByText("Talk board tap")).toBeInTheDocument();
    expect(screen.getByText(/Switched to Learn/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("Said something on Talk")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Learn" }));
    expect(screen.getByText("Started a Learn lesson")).toBeInTheDocument();
    expect(screen.getByText("Answered a Learn question")).toBeInTheDocument();
    expect(screen.queryByText("Said something on Talk")).not.toBeInTheDocument();
  });
});

describe("Analytics page shows recommendations before the activity logs", () => {
  beforeEach(() => {
    useActiveChildMock.mockReturnValue({
      children: [{ id: 1, name: "Alex" }],
      activeChildId: 1,
      activeChild: { id: 1, name: "Alex" },
      setActiveChildId: vi.fn(),
    });
    useTabletEventsListMock.mockReturnValue({ data: [], isLoading: false });
    server.use(
      http.get("/api/session-logs", () => HttpResponse.json([])),
      http.get("/api/behavior/outcomes", () => HttpResponse.json({ message: "Not found" }, { status: 404 })),
      http.get("/api/behavior/recommendations", () =>
        HttpResponse.json({
          childId: 1,
          computedAt: "2026-10-10T12:00:00.000Z",
          windowDays: 28,
          patterns: [],
          recommendations: [
            {
              interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
              rank: 1,
              effectivePriority: 1,
              title: "Show a visual schedule before transitions",
              caregiverAction: "Show the next two steps before switching activities.",
              href: "/dashboard/config",
              triggeredByPatterns: ["transition_difficulty"],
              trace: [],
            },
          ],
          suppressed: [],
          trace: [],
          metricsDigest: { abcEventCount: 3, tabletEventCount: 10, patternCount: 1 },
          clinicianReviewRequired: false,
        }),
      ),
    );
  });

  it("titles the page Analytics and puts What to do next above the Activity Logs section", async () => {
    render(<Logs />, { wrapper: createWrapper() });

    const recs = await screen.findByRole("heading", { name: "What to do next" });
    const logs = screen.getByRole("heading", { name: "Activity Logs" });

    expect(screen.getByRole("heading", { level: 1, name: "Analytics" })).toBeInTheDocument();
    expect(screen.getByText("Show a visual schedule before transitions")).toBeInTheDocument();
    expect(recs.compareDocumentPosition(logs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
