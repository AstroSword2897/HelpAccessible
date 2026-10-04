/**
 * AU-PLAY-02 slice 1b — PlayModePanel applies caregiver Playtime settings.
 *
 * RH3 wiring: PlayModePanel passes the child-view's allowedDomainIds to the galaxy.
 * RH4: world state loaded with no playable locations → data-testid="play-unavailable"
 *      ("Playtime isn't on right now") instead of the universe map; the panel's own motion is
 *      reduced when EITHER its reduceMotion prop OR the caregiver reducedMotion is true.
 */
import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { DOMAIN_IDS, DOMAINS, type DomainId } from "@shared/learn-and-play";
import { server } from "../../../../../test/setup";
import { PlayModePanel } from "./PlayModePanel";

const CHILD_VIEW_PATH = "/api/playtime/settings/child-view";
const WORLD_STATE_PATH = "/api/learn-and-play/world-state";

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function domainNode(id: DomainId) {
  return screen.queryByRole("button", { name: new RegExp(`^${escapeRegExp(DOMAINS[id].label)},`) });
}

function renderedDomainIds(): DomainId[] {
  return DOMAIN_IDS.filter((id) => domainNode(id) !== null);
}

function worldState(overrides: Record<string, unknown> = {}) {
  return {
    completedActivityCount: 0,
    countsByLocation: { train_station: 0, dino_dig: 0 },
    unlockedLocationIds: ["train_station"],
    unlockedObjectIds: [],
    playableLocationIds: ["train_station"],
    locationStates: { train_station: "playable", dino_dig: "locked-with-progress" },
    lastVisitedLocationId: null,
    ...overrides,
  };
}

const NO_PLAYABLE = {
  unlockedLocationIds: [],
  playableLocationIds: [],
  locationStates: { train_station: "unavailable", dino_dig: "unavailable" },
};

function childView(overrides: Record<string, unknown> = {}) {
  return {
    childId: 1,
    allowedDomainIds: null,
    sensoryIntensity: "standard",
    reducedMotion: false,
    soundEnabled: true,
    requiredSubdomainIds: [],
    ...overrides,
  };
}

type Served = { childViewHits: number };

function installHandlers(opts: {
  world?: Record<string, unknown> | null;
  childView?: Record<string, unknown> | null;
  childViewStatus?: number;
  /** Hold the world-state response until the child-view has been served (or a fallback timeout). */
  worldAfterChildView?: boolean;
}): Served {
  const served: Served = { childViewHits: 0 };
  let markChildViewServed: () => void = () => {};
  const childViewServed = new Promise<void>((resolve) => {
    markChildViewServed = resolve;
  });
  server.use(
    http.get("/api/learn-and-play/stars", () => HttpResponse.json({ childId: 1, balance: 0 })),
    http.get(CHILD_VIEW_PATH, () => {
      served.childViewHits += 1;
      setTimeout(markChildViewServed, 30);
      const status = opts.childViewStatus ?? 200;
      return HttpResponse.json(status === 200 ? (opts.childView ?? childView()) : { message: "x" }, {
        status,
      });
    }),
    http.get(WORLD_STATE_PATH, async () => {
      if (opts.worldAfterChildView) {
        await Promise.race([childViewServed, new Promise((r) => setTimeout(r, 400))]);
      }
      if (opts.world === null) return HttpResponse.json({ message: "nf" }, { status: 404 });
      return HttpResponse.json(worldState(opts.world ?? {}));
    }),
  );
  return served;
}

function renderPanel(reduceMotion = false) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={qc}>
      <Router>
        <PlayModePanel reduceMotion={reduceMotion} childId={1} canStartGames />
      </Router>
    </QueryClientProvider>,
  );
}

async function settle(ms = 80) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

describe("RH3 wiring: PlayModePanel passes the child-view's allowedDomainIds", () => {
  it("RH3: a caregiver list → only those domain nodes are offered in the galaxy", async () => {
    installHandlers({
      world: { lastVisitedLocationId: "train_station" },
      childView: childView({ allowedDomainIds: ["communication", "learning"] }),
    });
    renderPanel();

    await waitFor(() => expect(renderedDomainIds()).toEqual(["communication", "learning"]));
    expect(domainNode("motor")).toBeNull();
  });

  // Review: an empty galaxy with no explanation is confusing. With no activity types allowed there
  // is nothing to play, so the panel says so, exactly as it does when no worlds are playable.
  it("RH3: caregiver [] → no domain nodes, and 'Playtime isn't on right now' instead of an empty galaxy", async () => {
    installHandlers({
      world: { lastVisitedLocationId: "train_station" },
      childView: childView({ allowedDomainIds: [] }),
    });
    renderPanel();

    await waitFor(() => expect(screen.getByTestId("play-unavailable")).toHaveTextContent("Playtime isn't on right now"));
    expect(renderedDomainIds()).toEqual([]);
  });

  it("RH3: caregiver null (all allowed) → every domain node is offered", async () => {
    const served = installHandlers({
      world: { lastVisitedLocationId: "train_station" },
      childView: childView({ allowedDomainIds: null }),
    });
    renderPanel();

    await waitFor(() => expect(served.childViewHits).toBeGreaterThan(0));
    await settle();
    expect(renderedDomainIds()).toEqual([...DOMAIN_IDS]);
  });

  for (const status of [404, 500] as const) {
    it(`RH3 edge: child-view ${status} → Playtime still works with all domains`, async () => {
      const served = installHandlers({
        world: { lastVisitedLocationId: "train_station" },
        childViewStatus: status,
      });
      renderPanel();

      await waitFor(() => expect(served.childViewHits).toBeGreaterThan(0));
      await settle();
      expect(screen.queryByTestId("play-unavailable")).not.toBeInTheDocument();
      expect(renderedDomainIds()).toEqual([...DOMAIN_IDS]);
    });
  }
});

describe("RH4: no playable worlds", () => {
  it("RH4: no playable worlds shows 'Playtime isn't on right now' instead of the universe map", async () => {
    installHandlers({ world: { ...NO_PLAYABLE, lastVisitedLocationId: null } });
    renderPanel();

    const unavailable = await screen.findByTestId("play-unavailable");
    expect(unavailable).toHaveTextContent("Playtime isn't on right now");
    expect(screen.queryByTestId("playtime-universe-map")).not.toBeInTheDocument();
    expect(renderedDomainIds()).toEqual([]);
  });

  it("RH4: no playable worlds wins even when a last-visited location is remembered", async () => {
    installHandlers({ world: { ...NO_PLAYABLE, lastVisitedLocationId: "train_station" } });
    renderPanel();

    const unavailable = await screen.findByTestId("play-unavailable");
    expect(unavailable).toHaveTextContent("Playtime isn't on right now");
    expect(screen.queryByTestId("playtime-universe-map")).not.toBeInTheDocument();
    expect(renderedDomainIds()).toEqual([]);
  });

  it("RH4: with playable worlds the universe map shows and play-unavailable does not", async () => {
    installHandlers({ world: { lastVisitedLocationId: null } });
    renderPanel();

    await waitFor(() => expect(screen.getByTestId("playtime-universe-map")).toBeInTheDocument());
    expect(screen.queryByTestId("play-unavailable")).not.toBeInTheDocument();
  });

  it("RH4 edge: world state still loading → not 'unavailable' yet", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    installHandlers({});
    server.use(
      http.get(WORLD_STATE_PATH, async () => {
        await gate;
        return HttpResponse.json(worldState(NO_PLAYABLE));
      }),
    );
    renderPanel();

    await settle();
    expect(screen.getByTestId("play-section-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("play-unavailable")).not.toBeInTheDocument();
    release();
  });
});

describe("RH4: panel motion honours caregiver reducedMotion", () => {
  // Observable effect: with full motion the panel enters with a slide (inline translateY);
  // with reduced motion it only fades (no transform). Checked on first appearance.
  async function firstPlaySectionStyle() {
    const el = await screen.findByTestId("play-section");
    return el.getAttribute("style") ?? "";
  }

  it("RH4: control — prop false and caregiver false → panel slides in", async () => {
    installHandlers({ world: { lastVisitedLocationId: null }, worldAfterChildView: true });
    renderPanel(false);
    expect(await firstPlaySectionStyle()).toMatch(/translateY/);
  });

  it("RH4: caregiver reducedMotion=true with reduceMotion prop false → panel does not slide", async () => {
    installHandlers({
      world: { lastVisitedLocationId: null },
      childView: childView({ reducedMotion: true }),
      worldAfterChildView: true,
    });
    renderPanel(false);
    expect(await firstPlaySectionStyle()).not.toMatch(/translateY/);
  });

  it("RH4: reduceMotion prop true with caregiver false → panel does not slide", async () => {
    installHandlers({
      world: { lastVisitedLocationId: null },
      childView: childView({ reducedMotion: false }),
      worldAfterChildView: true,
    });
    renderPanel(true);
    expect(await firstPlaySectionStyle()).not.toMatch(/translateY/);
  });
});
