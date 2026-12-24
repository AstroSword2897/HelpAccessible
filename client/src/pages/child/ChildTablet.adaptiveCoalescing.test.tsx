/**
 * READY-1 §4.1: a burst of Talk taps becomes one COMMUNICATION_SUCCEEDED event with a count. Any other adaptive
 * event sends the group first, so the server sees them in the order the child produced them; hiding the page sends a
 * pending group. Every tap is still its own communication_tap (not checked here; see talkSupportWords).
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { adaptiveReadModel, server } from "../../../../test/setup";
import ChildTablet from "./ChildTablet";
import { TALK_TAP_GAP_MS } from "./tablet/talkTapGap";

vi.mock("@/lib/learn-and-play/featureFlag", () => ({ isLearnAndPlayUiEnabled: () => false }));
vi.mock("@/lib/voiceTts", async () => {
  const actual = await vi.importActual<typeof import("@/lib/voiceTts")>("@/lib/voiceTts");
  return { ...actual, speakCommunicationPhrase: vi.fn().mockResolvedValue(undefined), warmVoiceService: vi.fn() };
});

type Sent = { eventType: string; payload: Record<string, unknown> };
const sent: Sent[] = [];
let logs = 0;

/** V1-6: different tiles are 2.5 s apart; move the clock past the gap before the next one. */
async function passTapGap() {
  await act(async () => {
    vi.advanceTimersByTime(TALK_TAP_GAP_MS);
  });
}

/** Taps a tile and waits until it is recorded. */
async function tap(name: RegExp) {
  const before = logs;
  fireEvent.click(await screen.findByRole("button", { name }));
  await waitFor(() => expect(logs).toBeGreaterThan(before));
}

function renderTalk() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <Router>
        <ChildTablet />
      </Router>
    </QueryClientProvider>,
  );
}

const successes = () => sent.filter((e) => e.eventType === "COMMUNICATION_SUCCEEDED");

describe("Talk taps are grouped into one adaptive event (READY-1 §4.1)", () => {
  beforeEach(() => {
    // Only the clock is faked: passing the tap gap must not fire the 3 s grouping timer, which stays real.
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    sent.length = 0;
    logs = 0;
    window.history.replaceState(null, "", "/child");
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.post("/api/tablet/events", async ({ request }) => {
        const body = (await request.json()) as { events: unknown[] };
        return HttpResponse.json({ accepted: body.events.length, deduped: 0 }, { status: 201 });
      }),
      http.post("/api/session-logs", () => {
        logs += 1;
        return HttpResponse.json({ id: logs }, { status: 201 });
      }),
      http.post("/api/adaptive/event", async ({ request }) => {
        const body = (await request.json()) as Sent;
        sent.push({ eventType: body.eventType, payload: body.payload });
        return HttpResponse.json(adaptiveReadModel(1), { status: 201 });
      }),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  });

  // V1-6: with the 2.5 s tap gap, at most two tile taps fall inside one 3 s group.
  it("a tap then a distress tile send one success of 2, before the sensory signal", async () => {
    renderTalk();
    fireEvent.click(await screen.findByRole("button", { name: /^Feelings$/ }));
    await tap(/Optimistic/);
    await passTapGap();
    await tap(/Anxious/);

    await waitFor(() => expect(sent.some((e) => e.eventType === "SENSORY_OVERLOAD_DETECTED")).toBe(true));
    const order = sent.map((e) => e.eventType).filter((t) => t !== "SESSION_STARTED");
    expect(order).toEqual(["COMMUNICATION_SUCCEEDED", "SENSORY_OVERLOAD_DETECTED"]);
    expect(successes()[0].payload).toEqual({ modality: "aac", count: 2 });
  });

  it("hiding the page sends the pending group at once", async () => {
    renderTalk();
    fireEvent.click(await screen.findByRole("button", { name: /^Feelings$/ }));
    await tap(/Optimistic/);
    await passTapGap();
    await tap(/^Loved$/);
    expect(successes()).toHaveLength(0);

    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));

    await waitFor(() => expect(successes()).toHaveLength(1));
    expect(successes()[0].payload).toEqual({ modality: "aac", count: 2 });
  });
});
