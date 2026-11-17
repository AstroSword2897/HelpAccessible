import React from "react";
import { describe, expect, it, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { useBehaviorRecommendations } from "./use-behavior-recommendations";
import { server } from "../../../test/setup";

function createWrapper(qc?: QueryClient) {
  const client =
    qc ??
    new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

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

describe("useBehaviorRecommendations", () => {
  beforeEach(() => {
    server.use(
      http.get("/api/behavior/recommendations*", () => HttpResponse.json(emptyRecs, { status: 200 })),
    );
  });

  it("does not fetch when childId is null", () => {
    const { result } = renderHook(() => useBehaviorRecommendations(null), {
      wrapper: createWrapper(),
    });
    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.isFetching).toBe(false);
  });

  it("fetches recommendations for a child", async () => {
    const { result } = renderHook(() => useBehaviorRecommendations(1), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.recommendations).toEqual([]);
    expect(result.current.data?.childId).toBe(1);
  });
});
