/**
 * AU-PLAY-02 slice 1b — RH5: caregiver Playtime settings never affect Talk.
 *
 * With the most restrictive child-view (no domains, reduced motion, calm, sound off) and a
 * world state with no playable locations, the Talk tab is still rendered on the ChildTablet and
 * activating it shows the Talk panel (the AAC tile grid).
 */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import ChildTablet from "./ChildTablet";
import { server } from "../../../../test/setup";
import { activeBoardStorageKey } from "./tablet/constants";

vi.mock("@/lib/voiceTts", async () => {
  const actual = await vi.importActual<typeof import("@/lib/voiceTts")>("@/lib/voiceTts");
  return {
    ...actual,
    speakCommunicationPhrase: vi.fn().mockResolvedValue(undefined),
    warmVoiceService: vi.fn(),
  };
});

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

const NO_PLAYABLE_WORLD = {
  completedActivityCount: 0,
  countsByLocation: { train_station: 0, dino_dig: 0 },
  unlockedLocationIds: [],
  unlockedObjectIds: [],
  playableLocationIds: [],
  locationStates: { train_station: "unavailable", dino_dig: "unavailable" },
  lastVisitedLocationId: null,
};

const MOST_RESTRICTIVE_CHILD_VIEW = {
  childId: 1,
  allowedDomainIds: [],
  sensoryIntensity: "calm",
  reducedMotion: true,
  soundEnabled: false,
  requiredSubdomainIds: [],
};

function installRestrictiveHandlers() {
  server.use(
    http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
    http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
    http.post("/api/tablet/events", () => HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 })),
    http.post("/api/session-logs", async ({ request }) => {
      const b = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(
        {
          id: 1,
          childId: b.childId,
          eventType: b.eventType,
          details: b.details,
          isCorrect: null,
          responseTimeMs: null,
          createdAt: new Date().toISOString(),
        },
        { status: 201 },
      );
    }),
    http.get("/api/learn-and-play/stars", () => HttpResponse.json({ childId: 1, balance: 0 })),
    http.get("/api/playtime/settings/child-view", () =>
      HttpResponse.json(MOST_RESTRICTIVE_CHILD_VIEW, { status: 200 }),
    ),
    http.get("/api/learn-and-play/world-state", () => HttpResponse.json(NO_PLAYABLE_WORLD, { status: 200 })),
    http.post("/api/learn-and-play/world-state/visit", () =>
      HttpResponse.json(NO_PLAYABLE_WORLD, { status: 200 }),
    ),
  );
}

describe("RH5: Talk is never affected by caregiver Playtime settings", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/child");
    localStorage.removeItem(activeBoardStorageKey(1));
  });

  it("RH5: most restrictive child-view + no playable worlds → Talk tab rendered and shows the Talk panel", async () => {
    installRestrictiveHandlers();
    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(decodeURIComponent(screen.getByAltText("Avatar").getAttribute("src") ?? "")).toMatch(/My child/i);
    });

    // Talk tab is present from the start.
    expect(screen.getByRole("button", { name: /^talk$/i })).toBeInTheDocument();

    // Leave Talk for Playtime, so activating Talk is a real switch. (Required, not optional: a
    // missing Playtime tab must fail this test rather than silently skip the switch.)
    const playtimeTab = screen.getByRole("button", { name: /^playtime$/i });
    fireEvent.click(playtimeTab);
    await waitFor(() => expect(window.location.search).toMatch(/mode=world/));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /help me please/i })).not.toBeInTheDocument(),
    );

    const talkTab = screen.getByRole("button", { name: /^talk$/i });
    expect(talkTab).toBeEnabled();
    fireEvent.click(talkTab);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /help me please/i })).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /^talk$/i })).toHaveAttribute("aria-pressed", "true");
  });

  it("RH5: the Talk tile grid is shown on load with the most restrictive child-view", async () => {
    installRestrictiveHandlers();
    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /help me please/i })).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /^talk$/i })).toBeInTheDocument();
    expect(screen.queryByTestId("play-unavailable")).not.toBeInTheDocument();
  });
});
