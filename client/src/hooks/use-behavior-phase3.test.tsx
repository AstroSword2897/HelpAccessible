import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import {
  RecommendationsChangedError,
  useApplyCarePlanRecommendations,
  useBehaviorOutcomes,
  useCompleteIntervention,
} from "./use-behavior-phase3";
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

const emptyOutcomes = {
  schemaVersion: "1.0.0" as const,
  childId: 1,
  windowDays: 28,
  computedAt: "2026-05-28T12:00:00.000Z",
  adherence7d: {
    completedCount: 0,
    recommendedCount: 0,
    rate: 0,
    byIntervention: {},
    dataQualityNote: null,
  },
  frequencyTrend: {
    weeks: [],
    direction: "insufficient_data" as const,
    slopeEventsPerWeek: 0,
    sufficientData: false,
  },
  regulationTrend: {
    weeks: [],
    direction: "insufficient_data" as const,
    sufficientData: false,
  },
  recentCompletions: [],
  activePatternCount: 0,
  escalatedInterventionIds: [],
};

describe("useBehaviorOutcomes", () => {
  beforeEach(() => {
    server.use(
      http.get("/api/behavior/outcomes", () => HttpResponse.json(emptyOutcomes, { status: 200 })),
    );
  });

  it("does not fetch when childId is null", () => {
    const { result } = renderHook(() => useBehaviorOutcomes(null), { wrapper: createWrapper() });
    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.isFetching).toBe(false);
  });

  it("fetches outcomes for a child", async () => {
    const { result } = renderHook(() => useBehaviorOutcomes(1), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.childId).toBe(1);
  });
});

describe("useApplyCarePlanRecommendations", () => {
  it("POSTs apply and invalidates recommendations/outcomes", async () => {
    let body: unknown;
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    server.use(
      http.post("/api/care-plan/apply-recommendations", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          {
            schemaVersion: "1.0.0",
            childId: 1,
            appliedAt: "2026-05-28T12:00:00.000Z",
            inserted: [],
            skipped: [],
            carePlanItemCount: 0,
          },
          { status: 200 },
        );
      }),
    );

    const { result } = renderHook(() => useApplyCarePlanRecommendations(), {
      wrapper: createWrapper(qc),
    });

    await act(async () => {
      await result.current.mutateAsync({ childId: 1, recommendationRanks: [1] });
    });

    expect(body).toEqual(
      expect.objectContaining({ childId: 1, recommendationRanks: [1] }),
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["behaviorRecommendations", 1] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["behaviorOutcomes", 1] });
  });

  // BLM-D-01: the shown ideas' ids go to the server; a stale screen becomes a clear error and a refetch.
  it("sends interventionIds and turns a 409 RECOMMENDATIONS_CHANGED into RecommendationsChangedError", async () => {
    let body: unknown;
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    server.use(
      http.post("/api/care-plan/apply-recommendations", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ message: "RECOMMENDATIONS_CHANGED" }, { status: 409 });
      }),
    );

    const { result } = renderHook(() => useApplyCarePlanRecommendations(), {
      wrapper: createWrapper(qc),
    });

    let caught: unknown;
    await act(async () => {
      await result.current
        .mutateAsync({ childId: 1, interventionIds: ["PRE_TRANSITION_VISUAL_SCHEDULE"] })
        .catch((e: unknown) => { caught = e; });
    });

    expect(body).toEqual(expect.objectContaining({ childId: 1, interventionIds: ["PRE_TRANSITION_VISUAL_SCHEDULE"] }));
    expect(caught).toBeInstanceOf(RecommendationsChangedError);
    expect((caught as Error).message).toMatch(/suggestions were updated/i);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["behaviorRecommendations", 1] });
  });
});

describe("useCompleteIntervention", () => {
  it("POSTs completion and invalidates recommendations/outcomes", async () => {
    let body: unknown;
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    server.use(
      http.post("/api/behavior/interventions/complete", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          {
            schemaVersion: "1.0.0",
            completionId: 3,
            interventionId: "ENABLE_REGULATION_MODE",
            childId: 1,
            completedAt: "2026-05-28T12:00:00.000Z",
            source: "manual",
            isDuplicate: false,
            affectsRecommendations: true,
          },
          { status: 200 },
        );
      }),
    );

    const { result } = renderHook(() => useCompleteIntervention(), {
      wrapper: createWrapper(qc),
    });

    await act(async () => {
      await result.current.mutateAsync({
        childId: 1,
        interventionId: "ENABLE_REGULATION_MODE",
      });
    });

    expect(body).toMatchObject({
      childId: 1,
      interventionId: "ENABLE_REGULATION_MODE",
      source: "manual",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["behaviorRecommendations", 1] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["behaviorOutcomes", 1] });
    // GUIDE-1: Done can take the item out of the plan, so the plan is fetched again (no reload needed).
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["carePlanItems", 1] });
  });
});
