import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import {
  useCrisisEvents,
  useCrisisTransition,
  useTriggerSos,
  type CrisisEventsResponse,
} from "./use-crisis-events";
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

const emptyEvents: CrisisEventsResponse = {
  schemaVersion: "1.0.0",
  childId: 1,
  open: [],
  recent: [],
};

describe("useCrisisEvents", () => {
  beforeEach(() => {
    server.use(
      http.get("/api/crisis/events", () => HttpResponse.json(emptyEvents, { status: 200 })),
    );
  });

  it("does not fetch when childId is null", () => {
    const { result } = renderHook(() => useCrisisEvents(null), { wrapper: createWrapper() });
    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.isFetching).toBe(false);
  });

  it("fetches crisis events for a child", async () => {
    const { result } = renderHook(() => useCrisisEvents(1), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.open).toEqual([]);
  });

  it("uses 60s refetch interval when enabled", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const { result } = renderHook(() => useCrisisEvents(1), {
      wrapper: createWrapper(qc),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const query = qc.getQueryCache().find({ queryKey: ["crisisEvents", 1] });
    expect((query?.options as { refetchInterval?: number } | undefined)?.refetchInterval).toBe(60_000);
  });
});

describe("useTriggerSos", () => {
  it("POSTs SOS and invalidates crisis events", async () => {
    let sosBody: unknown;
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    server.use(
      http.get("/api/crisis/events", () => HttpResponse.json(emptyEvents, { status: 200 })),
      http.post("/api/crisis/sos", async ({ request }) => {
        sosBody = await request.json();
        return HttpResponse.json(
          {
            schemaVersion: "1.0.0",
            eventId: 42,
            isDuplicate: false,
            deliverySummary: { inApp: "pending", email: "pending" },
          },
          { status: 201 },
        );
      }),
    );

    const { result } = renderHook(() => useTriggerSos(), { wrapper: createWrapper(qc) });

    await act(async () => {
      await result.current.mutateAsync({ childId: 1, note: "Need backup" });
    });

    expect(sosBody).toEqual({ childId: 1, note: "Need backup" });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["crisisEvents", 1] });
  });
});

describe("useCrisisTransition", () => {
  it("POSTs acknowledge and invalidates crisis events", async () => {
    let path = "";
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    server.use(
      http.post("/api/crisis/events/:id/:action", ({ params }) => {
        path = `/api/crisis/events/${params.id}/${params.action}`;
        return HttpResponse.json(
          {
            schemaVersion: "1.0.0",
            eventId: Number(params.id),
            previousStatus: "open",
            newStatus: "acknowledged",
            transitionedAt: new Date().toISOString(),
            transitionedBy: 1,
            suppressedUntil: null,
          },
          { status: 200 },
        );
      }),
    );

    const { result } = renderHook(() => useCrisisTransition(), { wrapper: createWrapper(qc) });

    await act(async () => {
      await result.current.mutateAsync({ eventId: 5, action: "acknowledge", childId: 1 });
    });

    expect(path).toBe("/api/crisis/events/5/acknowledge");
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["crisisEvents", 1] });
  });
});
