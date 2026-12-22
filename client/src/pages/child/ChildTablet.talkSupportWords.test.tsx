/**
 * V1-3: the six core support words (Help, Break, Stop, No, More time, All done) are on Talk and work
 * with Learn & Play off. See docs/backlog/V1-3-talk-core-support-words.md §5.
 *
 * Renders the real ChildTablet against MSW with the Learn & Play UI flag off (or the per-child
 * Playtime setting off) and checks what a child can do from Talk: every word is visible, speaks,
 * and is logged on the right path (learner support for Help/Break/Stop/More time, a core
 * communication tap for No/All done); Stop opens the neutral options and "Keep going" stays on Talk;
 * presses are spaced by the V1-6 tap gap (2.5 s), as a child's would have to be;
 * nothing calls /api/play-comm.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import ChildTablet from "./ChildTablet";
import { TALK_TAP_GAP_MS } from "./tablet/talkTapGap";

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

// The queue is per child (S5-1 §7); this test renders child 1.
const TABLET_QUEUE_KEY = "auxel_tablet_event_queue_v2:1";
const WORDS = ["Help", "Break", "Stop", "No", "More time", "All done"];

type TabletEvent = { eventType: string; payload: Record<string, unknown> };
const flushedEvents: TabletEvent[] = [];
const requestedPaths: string[] = [];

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

/** Every tablet event the tap produced, whether still queued on the device or already sent. */
function tabletEvents(): TabletEvent[] {
  const queued = JSON.parse(localStorage.getItem(TABLET_QUEUE_KEY) ?? "[]") as TabletEvent[];
  return [...flushedEvents, ...queued];
}

function onRequest({ request }: { request: Request }) {
  requestedPaths.push(new URL(request.url).pathname);
}

/** V1-6: covered presses are 2.5 s apart; move the clock past the gap before the next one. */
async function passTapGap() {
  await act(async () => {
    vi.advanceTimersByTime(TALK_TAP_GAP_MS);
  });
}

async function renderTalk() {
  render(<ChildTablet />, { wrapper: createWrapper() });
  return screen.findByRole("group", { name: "Say it fast" });
}

describe("Talk core support words with Learn & Play off (V1-3)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    flags.lapEnabled = false;
    flushedEvents.length = 0;
    requestedPaths.length = 0;
    localStorage.removeItem(TABLET_QUEUE_KEY);
    speakCommunicationPhrase.mockReset();
    speakCommunicationPhrase.mockResolvedValue(undefined);
    window.history.replaceState(null, "", "/child");
    server.events.on("request:start", onRequest);
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/tablet/events", async ({ request }) => {
        const body = (await request.json()) as { events: TabletEvent[] };
        flushedEvents.push(...body.events);
        return HttpResponse.json({ accepted: body.events.length, deduped: 0 }, { status: 201 });
      }),
      http.post("/api/session-logs", () => HttpResponse.json({ id: 1 }, { status: 201 })),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    server.events.removeListener("request:start", onRequest);
    flags.lapEnabled = true;
  });

  it("shows all six words on Talk, in order", async () => {
    const row = await renderTalk();

    expect(within(row).getAllByRole("button").map((b) => b.textContent?.trim())).toEqual(WORDS);
  });

  it("each word speaks its label", async () => {
    const row = await renderTalk();

    for (const word of WORDS.filter((w) => w !== "Stop")) {
      speakCommunicationPhrase.mockClear();
      await passTapGap();
      fireEvent.click(within(row).getByRole("button", { name: word }));
      await waitFor(() => expect(speakCommunicationPhrase).toHaveBeenCalled());
      expect(speakCommunicationPhrase.mock.calls[0][0]).toBe(word);
    }
  });

  it("logs support requests as learner support and No / All done as core communication taps", async () => {
    const row = await renderTalk();

    // One word at a time, as a child taps: the row is disabled while the previous tap is logged.
    for (const word of ["Help", "Break", "More time", "No", "All done"]) {
      const button = within(row).getByRole("button", { name: word });
      await waitFor(() => expect(button).toBeEnabled());
      await passTapGap();
      const before = tabletEvents().length;
      fireEvent.click(button);
      await waitFor(() => expect(tabletEvents().length).toBeGreaterThan(before));
    }

    await waitFor(() => {
      const events = tabletEvents();
      expect(events.filter((e) => e.eventType.endsWith("_requested")).map((e) => [e.eventType, e.payload.source]).sort())
        .toEqual([
          ["break_requested", "talk"],
          ["help_requested", "talk"],
          ["more_time_requested", "talk"],
          // V1-3 §7: Break opens the calm break view, logged as calm mode for the BLM's regulation count.
          ["regulation_enter_requested", "talk"],
        ]);
      expect(
        events
          .filter((e) => e.eventType === "communication_tap")
          .map((e) => [e.payload.boardId, e.payload.tileId, e.payload.text, e.payload.kind])
          .sort(),
      ).toEqual([
        ["core", "all_done", "All done", "phrase"],
        ["core", "no", "No", "phrase"],
      ]);
    });
    expect(requestedPaths.filter((p) => p.startsWith("/api/play-comm"))).toEqual([]);
  });

  it("Stop opens the neutral options, and Keep going stays on Talk instead of a caregiver page", async () => {
    const row = await renderTalk();

    fireEvent.click(within(row).getByRole("button", { name: "Stop" }));

    const options = await screen.findByTestId("neutral-stop-options");
    await waitFor(() => expect(tabletEvents().some((e) => e.eventType === "stop_requested")).toBe(true));
    fireEvent.click(within(options).getByText("Keep going"));

    await waitFor(() => expect(screen.queryByTestId("neutral-stop-options")).not.toBeInTheDocument());
    expect(window.location.pathname).toBe("/child");
    expect(window.location.pathname).not.toBe("/welcome");
    expect(screen.getByRole("group", { name: "Say it fast" })).toBeInTheDocument();
  });

  // V1-3 §7 (owner decision 2026-10-22): the words speak AND act.
  it("Break gives a real break: a calm view logged as calm mode, where the child can still talk", async () => {
    const row = await renderTalk();

    fireEvent.click(within(row).getByRole("button", { name: "Break" }));

    const calm = await screen.findByRole("dialog", { name: "Break time" });
    await waitFor(() =>
      expect(tabletEvents().filter((e) => e.eventType === "regulation_enter_requested").map((e) => e.payload.source)).toEqual(["talk"]),
    );
    // Communication stays available during the break.
    expect(within(calm).getAllByRole("button").map((b) => b.textContent?.trim())).toEqual(["Help", "No", "All done", "Ready for more"]);
    speakCommunicationPhrase.mockClear();
    await passTapGap();
    fireEvent.click(within(calm).getByRole("button", { name: "No" }));
    await waitFor(() => expect(speakCommunicationPhrase.mock.calls[0]?.[0]).toBe("No"));
  });

  it("'Ready for more' ends the break, logs leaving calm mode, and returns to the same Talk board", async () => {
    const row = await renderTalk();
    fireEvent.click(within(row).getByRole("button", { name: "Break" }));
    const calm = await screen.findByRole("dialog", { name: "Break time" });

    fireEvent.click(within(calm).getByRole("button", { name: "Ready for more" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Break time" })).not.toBeInTheDocument());
    await waitFor(() => expect(tabletEvents().some((e) => e.eventType === "regulation_exit_requested")).toBe(true));
    expect(screen.getByRole("group", { name: "Say it fast" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/child");
  });

  it("Stop → 'Open support' opens the same calm break view (it used to be an empty 'Support' box)", async () => {
    const row = await renderTalk();
    fireEvent.click(within(row).getByRole("button", { name: "Stop" }));
    const options = await screen.findByTestId("neutral-stop-options");

    fireEvent.click(within(options).getByText("Open support"));

    expect(await screen.findByRole("dialog", { name: "Break time" })).toBeInTheDocument();
    await waitFor(() => expect(tabletEvents().some((e) => e.eventType === "regulation_enter_requested")).toBe(true));
  });

  it("stays on Talk when only the child's Playtime setting is off", async () => {
    flags.lapEnabled = true;
    server.use(
      http.get("/api/child-profile", () =>
        HttpResponse.json(
          {
            id: 1,
            userId: 1,
            name: "My child",
            avatar: "default-avatar.png",
            theme: "playful",
            complexityLevel: 1,
            interfaceType: "hybrid",
            sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
            communicationBoard: { icons: {} },
            playtimeEnabled: false,
          },
          { status: 200 },
        ),
      ),
    );

    const row = await renderTalk();

    expect(within(row).getAllByRole("button")).toHaveLength(WORDS.length);
  });

  // 2026-10-28 (V1-3 §3): a distress tile is a hard moment the child reported, recorded as its own event; an ordinary
  // tile is not. Both still speak and are recorded as a communication tap.
  it("a distress tile records a distress report; an ordinary tile does not", async () => {
    await renderTalk();
    fireEvent.click(await screen.findByRole("button", { name: /^Feelings$/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Anxious/ }));
    await waitFor(() => expect(tabletEvents().some((e) => e.eventType === "distress_reported")).toBe(true));
    await passTapGap();
    fireEvent.click(await screen.findByRole("button", { name: /Optimistic/ }));
    await waitFor(() => expect(tabletEvents().filter((e) => e.eventType === "communication_tap")).toHaveLength(2));
    const reports = tabletEvents().filter((e) => e.eventType === "distress_reported");
    expect(reports).toHaveLength(1);
    expect(reports[0].payload).toEqual({ boardId: "feelings", tileId: "anxious" });
  });

  // V1-3 §3: a pain-scale message is a hard moment, "No pain" is not; a severity is spoken as it reads.
  it("a pain message records a distress report and 'No pain' does not", async () => {
    await renderTalk();
    fireEvent.click(await screen.findByRole("button", { name: /^Pain Scale$/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Severe pain" }));
    await waitFor(() => expect(tabletEvents().some((e) => e.eventType === "distress_reported")).toBe(true));
    await passTapGap();
    fireEvent.click(await screen.findByRole("button", { name: "No pain" }));
    await waitFor(() => expect(tabletEvents().filter((e) => e.eventType === "communication_tap")).toHaveLength(2));
    const taps = tabletEvents().filter((e) => e.eventType === "communication_tap");
    expect(taps.map((t) => t.payload.text).sort()).toEqual(["No pain", "Severe pain"]);
    expect(tabletEvents().filter((e) => e.eventType === "distress_reported").map((e) => e.payload)).toEqual([
      { boardId: "pain-scale", tileId: "pain-composed" },
    ]);
    expect(speakCommunicationPhrase.mock.calls.map((c) => c[0])).toEqual(["Severe pain", "No pain"]);
  });
});
