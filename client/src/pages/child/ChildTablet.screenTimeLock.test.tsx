/**
 * V1-1: a screen-time lock restricts Playtime only — Talk stays on screen and working
 * (.claude/review-rules.md rule 1). See docs/backlog/V1-1-talk-under-screen-time-lock.md §5.
 *
 * Intended function: render the real ChildTablet against MSW, with the usage-status endpoint
 * reporting a lock, and check what a child can actually do:
 *  - locked: the Talk tile is visible, speaks and is logged; the banner explains the lock;
 *    there is no Playtime tab, even with ?mode=world; opening the caregiver PIN pad doesn't
 *    remove the board;
 *  - not locked, or the status request fails: no banner, normal tablet. These guard against
 *    over-correcting, i.e. hiding Playtime permanently or failing closed on Talk.
 * On a6e4ce5 (before the fix) the three locked cases fail; they pass after it.
 */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import ChildTablet from "./ChildTablet";
// D-2: the avatar is drawn locally from the child's initial; the name is never sent in a URL.
import { avatarSrcForProfile } from "../../components/child/AvatarPicker";
import { activeBoardStorageKey } from "./tablet/constants";
import type { ScreenTimeLockReason } from "@shared/parentalControls";
import { withPlaytimeOn } from "../../../../test/support/playtimeOn";

// PLAY-OFF-1: these tests exercise Playtime itself, so they turn it on.
withPlaytimeOn();

const speakCommunicationPhrase = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/voiceTts", async () => {
  const actual = await vi.importActual<typeof import("@/lib/voiceTts")>("@/lib/voiceTts");
  return {
    ...actual,
    speakCommunicationPhrase: (...args: unknown[]) => speakCommunicationPhrase(...args),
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

const sessionLogBodies: Record<string, unknown>[] = [];

function installTabletHandlers() {
  server.use(
    http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
    http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
    http.post("/api/tablet/events", () => HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 })),
    http.post("/api/session-logs", async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      sessionLogBodies.push(body);
      return HttpResponse.json(
        {
          id: sessionLogBodies.length,
          childId: body.childId,
          eventType: body.eventType,
          details: body.details,
          isCorrect: null,
          responseTimeMs: null,
          createdAt: new Date().toISOString(),
        },
        { status: 201 },
      );
    }),
  );
}

function lockWith(reason: ScreenTimeLockReason) {
  const status = { locked: true, reason, remainingMinutesToday: 0 };
  server.use(
    http.get("/api/parental-controls/usage/status", () => HttpResponse.json(status, { status: 200 })),
    http.post("/api/parental-controls/usage", () => HttpResponse.json(status, { status: 200 })),
  );
}

/** Waits until the profile has loaded (avatar alt carries the child's name). */
async function waitForTabletReady() {
  await waitFor(() => {
    expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
  });
}

describe("ChildTablet under a screen-time lock (V1-1)", () => {
  beforeEach(() => {
    sessionLogBodies.length = 0;
    speakCommunicationPhrase.mockReset();
    speakCommunicationPhrase.mockResolvedValue(undefined);
    window.history.replaceState(null, "", "/child");
    localStorage.removeItem(activeBoardStorageKey(1));
    installTabletHandlers();
  });

  it("daily limit: Talk tile speaks and logs, banner explains, Playtime tab is gone", async () => {
    lockWith("daily_limit");
    render(<ChildTablet />, { wrapper: createWrapper() });

    const banner = await screen.findByRole("region", { name: "Screen time" });
    expect(within(banner).getByText("Playtime is done for today")).toBeInTheDocument();
    expect(within(banner).getByText("Talk is still here.")).toBeInTheDocument();
    expect(within(banner).getByRole("button", { name: "Caregiver unlock" })).toBeInTheDocument();
    await waitForTabletReady();
    expect(screen.queryByRole("button", { name: "Playtime" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /help me please/i }));

    await waitFor(() => expect(speakCommunicationPhrase).toHaveBeenCalledTimes(1));
    expect(String(speakCommunicationPhrase.mock.calls[0]?.[0])).toMatch(/help me please/i);
    await waitFor(() => expect(sessionLogBodies).toHaveLength(1));
    expect(sessionLogBodies[0]).toMatchObject({ childId: 1, eventType: "communication" });
    expect(String(sessionLogBodies[0]?.details)).toMatch(/help me please/i);
  });

  it("outside window with ?mode=world: shows Talk, not My World", async () => {
    window.history.replaceState(null, "", "/child?mode=world");
    lockWith("outside_window");
    render(<ChildTablet />, { wrapper: createWrapper() });

    const banner = await screen.findByRole("region", { name: "Screen time" });
    expect(within(banner).getByText("Playtime is resting right now")).toBeInTheDocument();
    await waitForTabletReady();
    expect(await screen.findByRole("button", { name: /help me please/i })).toBeInTheDocument();
    expect(screen.queryByTestId("my-world-panel")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Playtime" })).not.toBeInTheDocument();
  });

  it("caregiver unlock opens the PIN pad while the Talk board stays on screen", async () => {
    lockWith("daily_limit");
    render(<ChildTablet />, { wrapper: createWrapper() });

    const banner = await screen.findByRole("region", { name: "Screen time" });
    fireEvent.click(within(banner).getByRole("button", { name: "Caregiver unlock" }));

    expect(await within(banner).findByRole("button", { name: "Backspace" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /help me please/i })).toBeInTheDocument();
  });

  it("not locked: no banner and the Playtime tab is offered", async () => {
    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitForTabletReady();
    expect(await screen.findByRole("button", { name: "Playtime" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Screen time" })).not.toBeInTheDocument();
  });

  it("status request fails: Talk is shown with no banner", async () => {
    server.use(
      http.get("/api/parental-controls/usage/status", () =>
        HttpResponse.json({ error: { message: "unavailable" } }, { status: 500 }),
      ),
    );
    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitForTabletReady();
    expect(await screen.findByRole("button", { name: /help me please/i })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Screen time" })).not.toBeInTheDocument();
  });
});
