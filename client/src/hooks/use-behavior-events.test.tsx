import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { useBehaviorEvents, useCreateBehaviorEvent } from "./use-behavior-events";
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

describe("useBehaviorEvents", () => {
  beforeEach(() => {
    server.use(
      http.get("/api/behavior-events", () => HttpResponse.json([], { status: 200 })),
    );
  });

  it("does not fetch when childId is null", () => {
    const { result } = renderHook(() => useBehaviorEvents(null), { wrapper: createWrapper() });
    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.isFetching).toBe(false);
  });

  it("fetches behavior events for a child", async () => {
    const { result } = renderHook(() => useBehaviorEvents(1), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([]);
  });
});

describe("useCreateBehaviorEvent", () => {
  it("POSTs event and invalidates behavior queries", async () => {
    let posted: unknown;
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    const created = {
      id: 9,
      childId: 1,
      antecedent: "noise",
      behavior: "cover ears",
      consequence: "quiet",
      severity: "medium",
      contextTags: [],
      notes: null,
      occurredAt: "2026-05-28T12:00:00.000Z",
      createdAt: "2026-05-28T12:00:00.000Z",
    };

    server.use(
      http.post("/api/behavior-events", async ({ request }) => {
        posted = await request.json();
        return HttpResponse.json(created, { status: 201 });
      }),
    );

    const { result } = renderHook(() => useCreateBehaviorEvent(), { wrapper: createWrapper(qc) });

    await act(async () => {
      await result.current.mutateAsync({
        childId: 1,
        antecedent: "noise",
        behavior: "cover ears",
        consequence: "quiet",
        severity: "medium",
        // D-14: the time must be inside the accepted range (not future, at most 90 days old), so it is relative.
        occurredAt: new Date(Date.now() - 60 * 60 * 1000),
      });
    });

    expect(posted).toMatchObject({
      childId: 1,
      antecedent: "noise",
      behavior: "cover ears",
      consequence: "quiet",
      severity: "medium",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["behaviorEvents", 1] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["behaviorRecommendations", 1] });
  });
});
