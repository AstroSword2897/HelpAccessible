/**
 * S5-2: Talk never waits on the network. A session-log request that hangs must not disable Talk; a
 * failed one must not show the child an error. See docs/backlog/S5-2-talk-never-waits-on-network.md §5.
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
// D-2: the avatar is drawn locally from the child's initial; the name is never sent in a URL.
import { avatarSrcForProfile } from "../../components/child/AvatarPicker";

const speakCommunicationPhrase = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/voiceTts", async () => {
  const actual = await vi.importActual<typeof import("@/lib/voiceTts")>("@/lib/voiceTts");
  return { ...actual, speakCommunicationPhrase: (...args: unknown[]) => speakCommunicationPhrase(...args), warmVoiceService: vi.fn() };
});

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }), toast }));

// The queue is per child (S5-1 §7); this test renders child 1.
const QUEUE = "auxel_tablet_event_queue_v2:1";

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

async function talkRow() {
  render(<ChildTablet />, { wrapper: createWrapper() });
  const row = await screen.findByRole("group", { name: "Say it fast" });
  await waitFor(() => {
    expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
  });
  return row;
}

const spoken = () => speakCommunicationPhrase.mock.calls.map((c) => c[0]);

/** V1-6: different words are 2.5 s apart; move the clock past the gap before the next one. */
async function passTapGap() {
  await act(async () => {
    vi.advanceTimersByTime(TALK_TAP_GAP_MS);
  });
}

describe("Talk never waits on the network (S5-2)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    speakCommunicationPhrase.mockClear();
    toast.mockClear();
    localStorage.removeItem(QUEUE);
    window.history.replaceState(null, "", "/child");
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/tablet/events", () => HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 })),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("a session-log request that never answers doesn't stop the next words", async () => {
    server.use(http.post("/api/session-logs", () => new Promise<Response>(() => {})));
    const row = await talkRow();

    fireEvent.click(within(row).getByRole("button", { name: "No" }));
    await waitFor(() => expect(spoken()).toContain("No"));
    await passTapGap();
    fireEvent.click(within(row).getByRole("button", { name: "All done" }));
    await passTapGap();
    fireEvent.click(within(row).getByRole("button", { name: "Help" }));

    await waitFor(() => expect(spoken()).toEqual(expect.arrayContaining(["No", "All done", "Help"])));
  });

  it("a failed session-log write shows the child no error, and the tap stays queued", async () => {
    server.use(http.post("/api/session-logs", () => HttpResponse.error()));
    const row = await talkRow();

    fireEvent.click(within(row).getByRole("button", { name: "No" }));

    await waitFor(() => expect(spoken()).toContain("No"));
    await new Promise((r) => setTimeout(r, 50));
    expect(toast.mock.calls.map((c) => (c[0] as { title?: string }).title)).not.toContain("Unable to save progress");
    const queue = JSON.parse(localStorage.getItem(QUEUE) ?? "[]") as { eventType: string; payload: { tileId?: string } }[];
    expect(queue.some((e) => e.eventType === "communication_tap" && e.payload.tileId === "no")).toBe(true);
  });

  it("the same word twice within the cooldown is spoken once", async () => {
    server.use(http.post("/api/session-logs", () => new Promise<Response>(() => {})));
    const row = await talkRow();

    fireEvent.click(within(row).getByRole("button", { name: "All done" }));
    fireEvent.click(within(row).getByRole("button", { name: "All done" }));
    await new Promise((r) => setTimeout(r, 100));

    expect(spoken().filter((w) => w === "All done")).toHaveLength(1);
  });
});
