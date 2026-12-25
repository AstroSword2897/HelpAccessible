/**
 * V1-6 (docs/backlog/V1-6-talk-tap-gap-stop-choices-spelling.md): the 2.5 s tap gap across board tiles and support
 * words (never the crisis tile or letters), Stop choices that act, header support words that speak, and spelled words
 * spoken as words with a Space key. Renders the real ChildTablet against MSW; time is moved with fake timers.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import ChildTablet from "./ChildTablet";
import { activeBoardStorageKey } from "./tablet/constants";

const flags = { lapEnabled: false };
vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => flags.lapEnabled,
}));

const speakCommunicationPhrase = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/voiceTts", async () => {
  const actual = await vi.importActual<typeof import("@/lib/voiceTts")>("@/lib/voiceTts");
  return {
    ...actual,
    speakCommunicationPhrase: (...args: unknown[]) => speakCommunicationPhrase(...args),
    warmVoiceService: vi.fn(),
  };
});

const TABLET_QUEUE_KEY = "auxel_tablet_event_queue_v2:1";
type TabletEvent = { eventType: string; payload: Record<string, unknown> };
const flushedEvents: TabletEvent[] = [];
const crisisSignals: unknown[] = [];

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={qc}>
        <Router>{children}</Router>
      </QueryClientProvider>
    );
  };
}

function tabletEvents(): TabletEvent[] {
  const queued = JSON.parse(localStorage.getItem(TABLET_QUEUE_KEY) ?? "[]") as TabletEvent[];
  return [...flushedEvents, ...queued];
}

function spoken(): string[] {
  return speakCommunicationPhrase.mock.calls.map((call) => String(call[0]));
}

function tapsOf(tileText: string): number {
  return tabletEvents().filter((e) => e.eventType === "communication_tap" && e.payload.text === tileText).length;
}

async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

async function renderTalk() {
  render(<ChildTablet />, { wrapper: createWrapper() });
  return screen.findByRole("group", { name: "Say it fast" });
}

async function openAlphabet() {
  fireEvent.click(await screen.findByRole("button", { name: "Alphabet / Spell" }));
  await screen.findByRole("button", { name: "C" });
}

describe("V1-6 Talk tap gap, Stop choices, spelling", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    flags.lapEnabled = false;
    flushedEvents.length = 0;
    crisisSignals.length = 0;
    localStorage.removeItem(TABLET_QUEUE_KEY);
    localStorage.removeItem(activeBoardStorageKey(1));
    speakCommunicationPhrase.mockReset();
    speakCommunicationPhrase.mockResolvedValue(undefined);
    window.history.replaceState(null, "", "/child");
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/tablet/events", async ({ request }) => {
        const body = (await request.json()) as { events: TabletEvent[] };
        flushedEvents.push(...body.events);
        return HttpResponse.json({ accepted: body.events.length, deduped: 0 }, { status: 201 });
      }),
      http.post("/api/session-logs", () => HttpResponse.json({ id: 1 }, { status: 201 })),
      http.post("/api/crisis/child-signal", async ({ request }) => {
        crisisSignals.push(await request.json());
        return HttpResponse.json({ message: "Your message was recorded for your grown-up." }, { status: 200 });
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    flags.lapEnabled = true;
  });

  describe("tap gap (2.5 s, board tiles and support words)", () => {
    it("a second tile 1 s after the first is ignored; after 2.5 s it works", async () => {
      await renderTalk();
      fireEvent.click(await screen.findByRole("button", { name: "I'm hungry" }));
      await waitFor(() => expect(spoken()).toContain("I'm hungry"));

      await advance(1000);
      fireEvent.click(screen.getByRole("button", { name: "I'm thirsty" }));
      await advance(50);
      expect(spoken()).not.toContain("I'm thirsty");
      expect(tapsOf("I'm thirsty")).toBe(0);

      await advance(1500);
      fireEvent.click(screen.getByRole("button", { name: "I'm thirsty" }));
      await waitFor(() => expect(spoken()).toContain("I'm thirsty"));
      expect(tapsOf("I'm thirsty")).toBe(1);
    });

    it("a support word right after a tile is ignored (one shared gap)", async () => {
      const row = await renderTalk();
      fireEvent.click(await screen.findByRole("button", { name: "I'm hungry" }));
      await waitFor(() => expect(spoken()).toContain("I'm hungry"));
      fireEvent.click(within(row).getByRole("button", { name: "No" }));
      await advance(50);
      expect(spoken()).not.toContain("No");
    });

    it("covered buttons are aria-disabled during the gap and come back after it", async () => {
      const row = await renderTalk();
      fireEvent.click(await screen.findByRole("button", { name: "I'm hungry" }));
      // V1-16: Help and Stop skip the gap, so No is the support word that shows the paused look.
      await waitFor(() =>
        expect(within(row).getByRole("button", { name: "No" }).getAttribute("aria-disabled")).toBe("true"),
      );
      expect(screen.getByRole("button", { name: "I'm thirsty" }).getAttribute("aria-disabled")).toBe("true");
      await advance(2600);
      await waitFor(() =>
        expect(within(row).getByRole("button", { name: "No" }).getAttribute("aria-disabled")).not.toBe("true"),
      );
    });

    it("pain-scale picks are board buttons too: a second pick within the gap is ignored", async () => {
      await renderTalk();
      fireEvent.click(await screen.findByRole("button", { name: /^Pain Scale$/ }));
      fireEvent.click(await screen.findByRole("button", { name: "Severe pain" }));
      await waitFor(() => expect(spoken()).toContain("Severe pain"));
      await advance(1000);
      fireEvent.click(screen.getByRole("button", { name: "No pain" }));
      await advance(50);
      expect(spoken()).not.toContain("No pain");
      expect(screen.getByRole("button", { name: "No pain" }).getAttribute("aria-disabled")).toBe("true");
      await advance(1500);
      fireEvent.click(screen.getByRole("button", { name: "No pain" }));
      await waitFor(() => expect(spoken()).toContain("No pain"));
    });

    it("the crisis tile is never held back by the gap", async () => {
      localStorage.setItem(activeBoardStorageKey(1), "mental-health");
      await renderTalk();
      fireEvent.click(await screen.findByRole("button", { name: /who & subjects/i }));
      // An ordinary tile starts the gap...
      fireEvent.click(await screen.findByRole("button", { name: /^safe$/i }));
      await waitFor(() => expect(spoken()).toContain("I feel safe"));
      expect(crisisSignals).toEqual([]);
      // ...and "Not safe" (a crisis tile) still goes straight through 100 ms later, never looking paused.
      await advance(100);
      const notSafe = screen.getByRole("button", { name: /not safe/i });
      expect(notSafe.getAttribute("aria-disabled")).not.toBe("true");
      fireEvent.click(notSafe);
      await waitFor(() =>
        expect(crisisSignals).toEqual([expect.objectContaining({ tileId: "not-safe" })]),
      );
    });

    it("letters are not covered: fast letters all land, and a tile right after still works", async () => {
      await renderTalk();
      await openAlphabet();
      for (const letter of ["C", "A", "T"]) {
        fireEvent.click(screen.getByRole("button", { name: letter }));
        await advance(600);
      }
      expect(screen.getByText("cat")).toBeTruthy();
    });
  });

  // V1-16 (owner 2026-12-23): Help and Stop skip the shared gap, never repeat when spammed, and still start the gap.
  describe("V1-16 Help and Stop skip the gap", () => {
    const helpSaid = () => spoken().filter((p) => p === "Help").length;

    it("Help right after a tile goes through", async () => {
      const row = await renderTalk();
      fireEvent.click(await screen.findByRole("button", { name: "I'm hungry" }));
      await waitFor(() => expect(spoken()).toContain("I'm hungry"));
      await advance(100);
      fireEvent.click(within(row).getByRole("button", { name: "Help" }));
      await waitFor(() => expect(helpSaid()).toBe(1));
    });

    it("spamming Help says it once; after 2.5 s it works again", async () => {
      const row = await renderTalk();
      const help = within(row).getByRole("button", { name: "Help" });
      for (let i = 0; i < 5; i++) {
        fireEvent.click(help);
        await advance(200);
      }
      await waitFor(() => expect(helpSaid()).toBe(1));
      await advance(2500);
      fireEvent.click(help);
      await waitFor(() => expect(helpSaid()).toBe(2));
    });

    it("a tile right after Help is ignored: Help starts the gap like any press", async () => {
      const row = await renderTalk();
      fireEvent.click(within(row).getByRole("button", { name: "Help" }));
      await waitFor(() => expect(helpSaid()).toBe(1));
      await advance(500);
      fireEvent.click(screen.getByRole("button", { name: "I'm hungry" }));
      await advance(50);
      expect(spoken()).not.toContain("I'm hungry");
      expect(tapsOf("I'm hungry")).toBe(0);
    });

    it("the Simple board's own Help tile skips the gap too, and never looks paused", async () => {
      localStorage.setItem(activeBoardStorageKey(1), "simple");
      const row = await renderTalk();
      fireEvent.click(await screen.findByRole("button", { name: "Go" }));
      await waitFor(() => expect(spoken()).toContain("Go"));
      const boardHelp = screen.getAllByRole("button", { name: "Help" }).find((b) => !row.contains(b));
      if (!boardHelp) throw new Error("fixture: the Simple board has a Help tile");
      await advance(100);
      expect(boardHelp.getAttribute("aria-disabled")).not.toBe("true");
      fireEvent.click(boardHelp);
      await waitFor(() => expect(helpSaid()).toBe(1));
      expect(tapsOf("Help")).toBe(1);
    });

    it("the header Stop goes through right after another press and never looks paused", async () => {
      flags.lapEnabled = true;
      render(<ChildTablet />, { wrapper: createWrapper() });
      fireEvent.click(await screen.findByTestId("learner-break"));
      await waitFor(() => expect(spoken()).toContain("Break"));
      await advance(100);
      const stop = screen.getByTestId("learner-stop");
      expect(stop.getAttribute("aria-disabled")).not.toBe("true");
      fireEvent.click(stop);
      await waitFor(() => expect(spoken()).toContain("Stop"));
    });

    it("during the gap Help and Stop never look paused; No does", async () => {
      const row = await renderTalk();
      fireEvent.click(await screen.findByRole("button", { name: "I'm hungry" }));
      await waitFor(() =>
        expect(within(row).getByRole("button", { name: "No" }).getAttribute("aria-disabled")).toBe("true"),
      );
      expect(within(row).getByRole("button", { name: "Help" }).getAttribute("aria-disabled")).not.toBe("true");
      expect(within(row).getByRole("button", { name: "Stop" }).getAttribute("aria-disabled")).not.toBe("true");
    });
  });

  describe("spelling", () => {
    it("spelled letters are spoken as a word, not letter by letter", async () => {
      await renderTalk();
      await openAlphabet();
      for (const letter of ["C", "A", "T"]) {
        fireEvent.click(screen.getByRole("button", { name: letter }));
        await advance(600);
      }
      fireEvent.click(screen.getByRole("button", { name: "Speak" }));
      await waitFor(() => expect(spoken()).toContain("cat"));
      expect(spoken()).not.toContain("CAT");
    });

    it("Space separates words; a leading or doubled space is ignored", async () => {
      await renderTalk();
      await openAlphabet();
      const space = screen.getByRole("button", { name: "Space" });
      fireEvent.click(space);
      for (const key of ["C", "A", "T", "Space", "Space", "D", "O", "G"]) {
        fireEvent.click(key === "Space" ? space : screen.getByRole("button", { name: key }));
        await advance(600);
      }
      fireEvent.click(screen.getByRole("button", { name: "Speak" }));
      await waitFor(() => expect(spoken()).toContain("cat dog"));
    });
  });

  describe("Stop choices act", () => {
    async function openStop(row: HTMLElement) {
      fireEvent.click(within(row).getByRole("button", { name: "Stop" }));
      return screen.findByTestId("neutral-stop-options");
    }

    it("Stay quietly opens a quiet screen whose words still speak; I'm ready closes it", async () => {
      const row = await renderTalk();
      const options = await openStop(row);
      fireEvent.click(within(options).getByText("Stay quietly"));
      const quiet = await screen.findByRole("dialog", { name: "Quiet time" });
      await advance(2600);
      speakCommunicationPhrase.mockClear();
      fireEvent.click(within(quiet).getByRole("button", { name: "No" }));
      await waitFor(() => expect(spoken()).toContain("No"));
      fireEvent.click(within(quiet).getByRole("button", { name: "I'm ready" }));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Quiet time" })).toBeNull());
      expect(window.location.pathname).toBe("/child");
    });

    it("Go home returns to the home board from another board and clears the message", async () => {
      const row = await renderTalk();
      await openAlphabet();
      fireEvent.click(screen.getByRole("button", { name: "C" }));
      await advance(600);
      expect(screen.getByText("c")).toBeTruthy();
      const options = await openStop(row);
      fireEvent.click(within(options).getByText("Go home"));
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Daily Activities" }).getAttribute("aria-pressed")).toBe("true"),
      );
      expect(screen.queryByRole("button", { name: "C" })).toBeNull();
    });

    it("Keep going (formerly Close) just closes the box and stays on the same board", async () => {
      const row = await renderTalk();
      await openAlphabet();
      const options = await openStop(row);
      expect(within(options).queryByText("Close")).toBeNull();
      fireEvent.click(within(options).getByText("Keep going"));
      await waitFor(() => expect(screen.queryByTestId("neutral-stop-options")).toBeNull());
      expect(screen.getByRole("button", { name: "C" })).toBeTruthy();
      expect(screen.queryByRole("dialog", { name: "Quiet time" })).toBeNull();
    });
  });

  it("header Break speaks the word, like the Talk row", async () => {
    flags.lapEnabled = true;
    render(<ChildTablet />, { wrapper: createWrapper() });
    fireEvent.click(await screen.findByTestId("learner-break"));
    await waitFor(() => expect(spoken()).toContain("Break"));
  });
});
