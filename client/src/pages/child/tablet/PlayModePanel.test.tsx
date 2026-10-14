import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { server } from "../../../../../test/setup";
import { PlayModePanel } from "./PlayModePanel";

vi.mock("@/pages/child/tablet/environments/LocationEnvironment", () => ({
  LocationEnvironment: (props: {
    locationId: string;
    onItemEarned?: (itemId: string) => void;
    onCustomize?: (optionId: string, valueId: string) => void;
  }) => (
    <div data-testid="location-environment" data-location={props.locationId}>
      <button type="button" data-testid="fake-earn" onClick={() => props.onItemEarned?.("train_station.dining_car")} />
      <button type="button" data-testid="fake-customize" onClick={() => props.onCustomize?.("train_station.banner", "teal")} />
    </div>
  ),
}));

vi.mock("@/components/learn-and-play/PlayGalaxyView", () => ({
  PlayGalaxyView: (props: { onSelectDomain: (domainId: string) => void }) => (
    <button type="button" data-testid="galaxy" onClick={() => props.onSelectDomain("communication")}>
      Communication
    </button>
  ),
}));

function renderPanel() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <Router>
        <PlayModePanel reduceMotion={false} childId={1} canStartGames />
      </Router>
    </QueryClientProvider>,
  );
}

function worldStateResponse(overrides: Partial<Record<string, unknown>> = {}) {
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
    customizationEnabled: false,
    allowedCustomizationOptionIds: [],
    ...overrides,
  };
}

describe("PlayModePanel (My World persistent shell)", () => {
  it("mounts on the universe map when no prior visit exists", async () => {
    server.use(
      http.get("/api/learn-and-play/world-state", () => HttpResponse.json(worldStateResponse(), { status: 200 })),
    );
    renderPanel();

    await waitFor(() => {
      expect(screen.getByTestId("playtime-universe-map")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("location-environment")).not.toBeInTheDocument();
  });

  it("restores directly into the location environment when lastVisitedLocationId is already set", async () => {
    server.use(
      http.get("/api/learn-and-play/world-state", () =>
        HttpResponse.json(worldStateResponse({ lastVisitedLocationId: "train_station" }), { status: 200 }),
      ),
    );
    renderPanel();

    await waitFor(() => {
      expect(screen.getByTestId("location-environment")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("playtime-universe-map")).not.toBeInTheDocument();
    expect(screen.getByTestId("back-to-my-world")).toBeInTheDocument();
  });

  it("tapping a playable location moves to that location's environment and persists the visit", async () => {
    let visitedWith: unknown = null;
    server.use(
      http.get("/api/learn-and-play/world-state", () => HttpResponse.json(worldStateResponse(), { status: 200 })),
      http.post("/api/learn-and-play/world-state/visit", async ({ request }) => {
        visitedWith = await request.json();
        return HttpResponse.json(worldStateResponse({ lastVisitedLocationId: "train_station" }), {
          status: 200,
        });
      }),
    );
    renderPanel();

    await waitFor(() => {
      expect(screen.getByTestId("world-location-train_station")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("world-location-train_station"));

    await waitFor(() => {
      expect(screen.getByTestId("location-environment")).toBeInTheDocument();
    });
    expect(visitedWith).toMatchObject({ childId: 1, locationId: "train_station" });
  });

  it("'back to My World' persists the cleared pointer so a remount does not resume the old location", async () => {
    let currentLastVisited: string | null = "train_station";
    server.use(
      http.get("/api/learn-and-play/world-state", () =>
        HttpResponse.json(worldStateResponse({ lastVisitedLocationId: currentLastVisited }), { status: 200 }),
      ),
      http.post("/api/learn-and-play/world-state/visit", async ({ request }) => {
        const body = (await request.json()) as { locationId: string | null };
        currentLastVisited = body.locationId;
        return HttpResponse.json(worldStateResponse({ lastVisitedLocationId: currentLastVisited }), {
          status: 200,
        });
      }),
    );
    renderPanel();

    await waitFor(() => {
      expect(screen.getByTestId("location-environment")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("back-to-my-world"));

    await waitFor(() => {
      expect(screen.getByTestId("playtime-universe-map")).toBeInTheDocument();
    });
    expect(currentLastVisited).toBeNull();
  });

  it("inside a location the domain galaxy stays below the scene, so domain play is still reachable", async () => {
    server.use(
      http.get("/api/learn-and-play/world-state", () =>
        HttpResponse.json(worldStateResponse({ lastVisitedLocationId: "train_station" }), { status: 200 }),
      ),
    );
    const onDomainSelect = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <Router>
          <PlayModePanel reduceMotion={false} childId={1} canStartGames onDomainSelect={onDomainSelect} />
        </Router>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("location-environment")).toBeInTheDocument());
    expect(screen.getByRole("region", { name: "All activities" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("galaxy"));
    expect(onDomainSelect).toHaveBeenCalledWith("communication");
  });

  it("an earned item and a decoration choice reach the server as identity only", async () => {
    let earnedWith: unknown = null;
    let customizedWith: unknown = null;
    server.use(
      http.get("/api/learn-and-play/world-state", () =>
        HttpResponse.json(worldStateResponse({ lastVisitedLocationId: "train_station" }), { status: 200 }),
      ),
      http.post("/api/learn-and-play/world-state/progress", async ({ request }) => {
        earnedWith = await request.json();
        return HttpResponse.json(worldStateResponse({ lastVisitedLocationId: "train_station" }), { status: 200 });
      }),
      http.post("/api/learn-and-play/world-state/customization", async ({ request }) => {
        customizedWith = await request.json();
        return HttpResponse.json(worldStateResponse({ lastVisitedLocationId: "train_station" }), { status: 200 });
      }),
    );
    renderPanel();
    await waitFor(() => expect(screen.getByTestId("location-environment")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("fake-earn"));
    await waitFor(() => expect(earnedWith).not.toBeNull());
    expect(earnedWith).toEqual({ childId: 1, itemId: "train_station.dining_car" });

    fireEvent.click(screen.getByTestId("fake-customize"));
    await waitFor(() => expect(customizedWith).not.toBeNull());
    expect(customizedWith).toEqual({ childId: 1, optionId: "train_station.banner", valueId: "teal" });
  });
});
