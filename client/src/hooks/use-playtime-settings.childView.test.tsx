/**
 * AU-PLAY-02 slice 1b — RH1: `usePlaytimeChildView(childId)`.
 *
 * Contract: react-query hook that GETs /api/playtime/settings/child-view?childId=N with
 * credentials included, parses with the shared schema, returns the data; disabled when childId
 * is null; resolves to null on 401/403/404.
 */
import React from "react";
import { describe, expect, it } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../test/setup";
import { usePlaytimeChildView } from "./use-playtime-settings";

const CHILD_VIEW_PATH = "/api/playtime/settings/child-view";

function childView(overrides: Record<string, unknown> = {}) {
  return {
    childId: 1,
    allowedDomainIds: ["communication", "motor"],
    sensoryIntensity: "standard",
    reducedMotion: false,
    soundEnabled: true,
    requiredSubdomainIds: [],
    ...overrides,
  };
}

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

describe("RH1: usePlaytimeChildView", () => {
  it("RH1: fetches the child-view for the given child with credentials and returns the parsed data", async () => {
    const seen: { childId: string | null; credentials: string }[] = [];
    server.use(
      http.get(CHILD_VIEW_PATH, ({ request }) => {
        const url = new URL(request.url);
        seen.push({ childId: url.searchParams.get("childId"), credentials: request.credentials });
        return HttpResponse.json(
          childView({
            childId: 7,
            sensoryIntensity: "calm",
            reducedMotion: true,
            soundEnabled: false,
            requiredSubdomainIds: ["comm_request"],
          }),
        );
      }),
    );

    const { result } = renderHook(() => usePlaytimeChildView(7), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({
      childId: 7,
      allowedDomainIds: ["communication", "motor"],
      sensoryIntensity: "calm",
      reducedMotion: true,
      soundEnabled: false,
      requiredSubdomainIds: ["comm_request"],
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual({ childId: "7", credentials: "include" });
  });

  it("RH1: allowedDomainIds null (all allowed) is preserved as null, not coerced to a list", async () => {
    server.use(http.get(CHILD_VIEW_PATH, () => HttpResponse.json(childView({ allowedDomainIds: null }))));
    const { result } = renderHook(() => usePlaytimeChildView(1), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.allowedDomainIds).toBeNull();
  });

  it("RH1: allowedDomainIds [] (none allowed) is preserved as an empty list, not coerced to null", async () => {
    server.use(http.get(CHILD_VIEW_PATH, () => HttpResponse.json(childView({ allowedDomainIds: [] }))));
    const { result } = renderHook(() => usePlaytimeChildView(1), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.allowedDomainIds).toEqual([]);
  });

  it("RH1: is disabled when childId is null — no request is made and there is no data", async () => {
    let hits = 0;
    server.use(
      http.get(CHILD_VIEW_PATH, () => {
        hits += 1;
        return HttpResponse.json(childView());
      }),
    );
    const { result } = renderHook(() => usePlaytimeChildView(null), { wrapper: wrapper() });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(hits).toBe(0);
    expect(result.current.data).toBeUndefined();
    expect(result.current.fetchStatus).toBe("idle");
  });

  for (const status of [401, 403, 404] as const) {
    it(`RH1: resolves to null (not an error) on ${status}`, async () => {
      server.use(
        http.get(CHILD_VIEW_PATH, () => HttpResponse.json({ message: "nope" }, { status })),
      );
      const { result } = renderHook(() => usePlaytimeChildView(1), { wrapper: wrapper() });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toBeNull();
      expect(result.current.isError).toBe(false);
    });
  }
});
