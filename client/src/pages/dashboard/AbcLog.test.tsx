import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import AbcLog from "./AbcLog";
import { server } from "../../../../test/setup";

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

const emptyPatterns = {
  childId: 1,
  computedAt: "2026-05-28T12:00:00.000Z",
  windowDays: 28,
  abcEventCount: 0,
  tabletEventCount: 0,
  severityCounts: { low: 0, medium: 0, high: 0 },
  weeklyAbcTrend: [],
  topAntecedents: [],
  topBehaviors: [],
  triggerLoops: [],
  topContextTags: [],
  tabletEngagement: {
    communicationTaps: 0,
    promptCompletions: 0,
    regulationRequests: 0,
    avgCommunicationsPerDay: null,
  },
  recoveryMinutesMedian: null,
  detectedPatterns: [],
  insights: [],
  measurementQuality: {
    status: "abstained",
    analysisPeriod: "intervention",
    abstentionReasons: ["NO_INTERVENTION_OBSERVATIONS"],
    baselineObservationCount: 0,
    interventionObservationCount: 0,
    excludedBaselineObservationCount: 0,
    baselineComparison: "unavailable",
    skillStateUse: "context_only",
    promptLevelObservations: { full: 0, partial: 0, gesture: 0, independent: 0, unknown: 0 },
  },
};

const emptyRecs = {
  childId: 1,
  computedAt: "2026-05-28T12:00:00.000Z",
  windowDays: 28,
  patterns: [],
  recommendations: [],
  suppressed: [],
  trace: [],
  metricsDigest: {
    abcEventCount: 0,
    tabletEventCount: 0,
    patternCount: 0,
  },
  clinicianReviewRequired: false,
  measurementQuality: {
    status: "abstained",
    analysisPeriod: "intervention",
    abstentionReasons: ["NO_INTERVENTION_OBSERVATIONS"],
    baselineObservationCount: 0,
    interventionObservationCount: 0,
    excludedBaselineObservationCount: 0,
    baselineComparison: "unavailable",
    skillStateUse: "context_only",
    promptLevelObservations: { full: 0, partial: 0, gesture: 0, independent: 0, unknown: 0 },
  },
};

describe("AbcLog", () => {
  beforeEach(() => {
    localStorage.setItem("auxel_onboarding_complete_v1", "1");
    localStorage.setItem("auxel_active_child_id", "1");
    server.use(
      http.get("/api/behavior-events*", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/behavior-events/patterns*", () => HttpResponse.json(emptyPatterns, { status: 200 })),
      http.get("/api/behavior/recommendations*", () => HttpResponse.json(emptyRecs, { status: 200 })),
    );
  });

  it("shows empty state when there are no ABC entries", async () => {
    render(<AbcLog />, { wrapper: createWrapper() });
    expect(await screen.findByText("No ABC entries yet.")).toBeInTheDocument();
    expect(await screen.findByText("More observations are needed")).toBeInTheDocument();
  });

  it("keeps Save disabled when antecedent is empty", async () => {
    render(<AbcLog />, { wrapper: createWrapper() });
    await screen.findByRole("heading", { name: /ABC quick log/i });

    fireEvent.change(screen.getByPlaceholderText(/What did you observe/i), {
      target: { value: "covering ears" },
    });
    fireEvent.change(screen.getByPlaceholderText(/What happened after/i), {
      target: { value: "quiet space" },
    });

    const save = screen.getByRole("button", { name: /Save entry/i });
    expect(save).toBeDisabled();
  });
});
