import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse, delay } from "msw";
import { server } from "../../../../test/setup";
import { useRecordProgress, useSetCustomization, useVisitLocation } from "./useWorldState";

/**
 * The world-state writes run on the child's tablet. An expired session must never navigate the
 * tablet away (Talk has to stay reachable), a temporary failure must not lose an earned item, and
 * a slow older response must not overwrite a newer one (review of PR #223).
 */
const CHILD = 7;
const WORLD_KEY = ["learnAndPlayWorldState", CHILD];

function worldState(overrides: Record<string, unknown> = {}) {
  return {
    completedActivityCount: 0,
    countsByLocation: { train_station: 0, dino_dig: 0 },
    unlockedLocationIds: ["train_station"],
    unlockedObjectIds: [],
    playableLocationIds: ["train_station"],
    locationStates: { train_station: "playable", dino_dig: "locked-with-progress" },
    lastVisitedLocationId: null,
    sensoryControls: { sensoryIntensity: "standard", reducedMotion: false, soundEnabled: true },
    earnedItemIds: [],
    customizationChoices: {
      "train_station.banner": "cream",
      "train_station.planter": "red",
      "dino_dig.pennant": "red",
      "dino_dig.crate_tag": "green",
    },
    customizationEnabled: true,
    allowedCustomizationOptionIds: ["train_station.banner"],
    ...overrides,
  };
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

let navigations: string[];
const realLocation = window.location;

beforeEach(() => {
  navigations = [];
  // jsdom doesn't navigate, so record any attempt to.
  const stub = {
    ...realLocation,
    pathname: "/child",
    get href() {
      return "http://localhost/child";
    },
    set href(value: string) {
      navigations.push(value);
    },
  };
  Object.defineProperty(window, "location", { configurable: true, value: stub });
});

afterEach(() => {
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
  vi.useRealTimers();
});

describe("world-state writes on the child tablet", () => {
  it.each([
    ["visit", (c: number) => useVisitLocation(c), "/api/learn-and-play/world-state/visit", null],
    ["progress", (c: number) => useRecordProgress(c), "/api/learn-and-play/world-state/progress", "train_station.dining_car"],
    ["customization", (c: number) => useSetCustomization(c), "/api/learn-and-play/world-state/customization", { optionId: "train_station.banner", valueId: "teal" }],
  ] as const)("an expired session on %s never navigates the tablet away", async (_name, hook, path, arg) => {
    server.use(http.post(path, () => HttpResponse.json({ message: "Not signed in" }, { status: 401 })));
    const { wrapper } = setup();
    const { result } = renderHook(() => hook(CHILD), { wrapper });
    await act(async () => {
      await (result.current.mutateAsync as (a: unknown) => Promise<unknown>)(arg).catch(() => undefined);
    });
    expect(navigations).toEqual([]);
  });

  it("an earned item survives temporary server errors (retried until it lands)", async () => {
    let calls = 0;
    server.use(
      http.post("/api/learn-and-play/world-state/progress", () => {
        calls += 1;
        if (calls < 3) return HttpResponse.json({ message: "busy" }, { status: 503 });
        return HttpResponse.json(worldState({ earnedItemIds: ["train_station.dining_car"] }));
      }),
    );
    const { client, wrapper } = setup();
    const { result } = renderHook(() => useRecordProgress(CHILD), { wrapper });
    act(() => result.current.mutate("train_station.dining_car"));
    await waitFor(() => expect(result.current.isSuccess).toBe(true), { timeout: 10_000 });
    expect(calls).toBe(3);
    expect((client.getQueryData(WORLD_KEY) as { earnedItemIds: string[] }).earnedItemIds).toEqual([
      "train_station.dining_car",
    ]);
  }, 15_000);

  it("a rejected item (4xx) is not retried", async () => {
    let calls = 0;
    server.use(
      http.post("/api/learn-and-play/world-state/progress", () => {
        calls += 1;
        return HttpResponse.json({ message: "Unknown item." }, { status: 400 });
      }),
    );
    const { wrapper } = setup();
    const { result } = renderHook(() => useRecordProgress(CHILD), { wrapper });
    act(() => result.current.mutate("ghost.item"));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(calls).toBe(1);
  });

  it("a slow older response never overwrites a newer one", async () => {
    let calls = 0;
    server.use(
      http.post("/api/learn-and-play/world-state/customization", async ({ request }) => {
        calls += 1;
        const body = (await request.json()) as { valueId: string };
        // The first choice answers last.
        if (body.valueId === "teal") await delay(150);
        return HttpResponse.json(
          worldState({
            customizationChoices: { ...worldState().customizationChoices, "train_station.banner": body.valueId },
          }),
        );
      }),
      http.get("/api/learn-and-play/world-state", () =>
        HttpResponse.json(
          worldState({
            customizationChoices: { ...worldState().customizationChoices, "train_station.banner": "rose" },
          }),
        ),
      ),
    );
    const { client, wrapper } = setup();
    const { result } = renderHook(() => useSetCustomization(CHILD), { wrapper });
    await act(async () => {
      const first = result.current.mutateAsync({ optionId: "train_station.banner", valueId: "teal" });
      const second = result.current.mutateAsync({ optionId: "train_station.banner", valueId: "rose" });
      await Promise.all([first, second]);
    });
    expect(calls).toBe(2);
    await waitFor(() =>
      expect(
        (client.getQueryData(WORLD_KEY) as { customizationChoices: Record<string, string> }).customizationChoices[
          "train_station.banner"
        ],
      ).toBe("rose"),
    );
    // And it stays there: nothing older lands afterwards.
    await new Promise((r) => setTimeout(r, 200));
    expect(
      (client.getQueryData(WORLD_KEY) as { customizationChoices: Record<string, string> }).customizationChoices[
        "train_station.banner"
      ],
    ).toBe("rose");
  });
});
