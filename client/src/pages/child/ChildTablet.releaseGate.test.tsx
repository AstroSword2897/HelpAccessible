/**
 * S3-2: with Learn & Play off (V1.0), the child tablet offers Talk only. No Playtime tab, no way in
 * by a ?mode link, and no request to a Learn & Play API. See
 * docs/backlog/S3-2-tablet-playtime-release-gate.md §5.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import ChildTablet from "./ChildTablet";
// D-2: the avatar is drawn locally from the child's initial; the name is never sent in a URL.
import { avatarSrcForProfile } from "../../components/child/AvatarPicker";

const flags = { lapEnabled: false };
vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => flags.lapEnabled,
}));

vi.mock("@/lib/voiceTts", async () => {
  const actual = await vi.importActual<typeof import("@/lib/voiceTts")>("@/lib/voiceTts");
  return { ...actual, speakCommunicationPhrase: vi.fn().mockResolvedValue(undefined), warmVoiceService: vi.fn() };
});

const EXCLUDED_API_PREFIXES = ["/api/learn-and-play", "/api/play-comm", "/api/playtime"];
const requestedPaths: string[] = [];
const sessionLogs: unknown[] = [];

function onRequest({ request }: { request: Request }) {
  requestedPaths.push(new URL(request.url).pathname);
}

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

async function renderTablet() {
  render(<ChildTablet />, { wrapper: createWrapper() });
  await waitFor(() => {
    expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
  });
}

describe("ChildTablet with Learn & Play released off (S3-2)", () => {
  beforeEach(() => {
    flags.lapEnabled = false;
    requestedPaths.length = 0;
    sessionLogs.length = 0;
    window.history.replaceState(null, "", "/child");
    server.events.on("request:start", onRequest);
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/tablet/events", () => HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 })),
      http.post("/api/session-logs", async ({ request }) => {
        sessionLogs.push(await request.json());
        return HttpResponse.json({ id: sessionLogs.length }, { status: 201 });
      }),
    );
  });

  afterEach(() => {
    server.events.removeListener("request:start", onRequest);
    flags.lapEnabled = true;
  });

  it("shows Talk and no Playtime tab", async () => {
    await renderTablet();

    expect(screen.getByRole("button", { name: "Talk" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Playtime" })).not.toBeInTheDocument();
  });

  it.each(["world", "games", "prompts"])("a ?mode=%s link lands on Talk and calls no Learn & Play API", async (mode) => {
    window.history.replaceState(null, "", `/child?mode=${mode}`);
    await renderTablet();
    // Let any mounted panel's queries start.
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(screen.getByRole("group", { name: "Say it fast" })).toBeInTheDocument();
    expect(screen.queryByText(/Learning Time/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId("my-world-sections")).not.toBeInTheDocument();
    expect(requestedPaths.filter((p) => EXCLUDED_API_PREFIXES.some((x) => p.startsWith(x)))).toEqual([]);
  });

  it("Talk still works", async () => {
    await renderTablet();
    const row = screen.getByRole("group", { name: "Say it fast" });

    fireEvent.click(within(row).getByRole("button", { name: "No" }));

    await waitFor(() => expect(sessionLogs).toHaveLength(1));
  });

  it("with Learn & Play on, the Playtime tab is offered", async () => {
    flags.lapEnabled = true;
    await renderTablet();

    expect(screen.getByRole("button", { name: "Playtime" })).toBeInTheDocument();
  });
});
