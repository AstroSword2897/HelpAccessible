/**
 * Play/Learn crash must not unmount Talk / safety-capable chrome (P0.4).
 */
import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";

vi.mock("./tablet/PlayModePanel", () => ({
  PlayModePanel: () => {
    throw new Error("forced PlayModePanel crash");
  },
}));

import ChildTablet from "./ChildTablet";
// D-2: the avatar is drawn locally from the child's initial; the name is never sent in a URL.
import { avatarSrcForProfile } from "../../components/child/AvatarPicker";
import { withPlaytimeOn } from "../../../../test/support/playtimeOn";

// PLAY-OFF-1: these tests exercise Playtime itself, so they turn it on.
withPlaytimeOn();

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

describe("ChildTablet ErrorBoundary isolation (P0.4)", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/child");
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () =>
        HttpResponse.json(
          {
            id: 1,
            childId: 1,
            domainScores: { communication: 1, social: 2, adaptive: 3, play: 3 },
            supportLevel: 2,
            recommendedComplexity: 2,
            freeResponseData: null,
            aiSummary: null,
            completedAt: new Date().toISOString(),
          },
          { status: 200 },
        ),
      ),
      http.post("/api/tablet/events", async () =>
        HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 }),
      ),
      http.post("/api/session-logs", async () =>
        HttpResponse.json({ id: 1 }, { status: 201 }),
      ),
    );
  });

  it("galaxy crash shows fallback while the AAC drawer and Talk tab remain usable", async () => {
    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
    });

    fireEvent.click(screen.getByRole("button", { name: /playtime/i }));
    await waitFor(() => {
      expect(screen.getByTestId("error-boundary-fallback")).toBeInTheDocument();
    });
    expect(screen.getByText(/Play paused/i)).toBeInTheDocument();
    // Fast Support stays mounted when a galaxy section crashes.
    expect(screen.getByTestId("fast-support-tray")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^talk$/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /help me please/i })).toBeInTheDocument();
    });
    expect(screen.queryByTestId("error-boundary-fallback")).not.toBeInTheDocument();
  });
});
