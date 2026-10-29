/**
 * V1-4: a failed child-profile request must not take Talk away. See
 * docs/backlog/V1-4-talk-on-profile-load-failure.md §5.
 *
 * Renders the real ChildTablet against MSW with GET /api/child-profile failing (500) and checks
 * that Talk works on the standard board with a notice, Playtime isn't offered, and Try again
 * recovers; a 404 (no profile) still shows "Child profile not found".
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

const flags = { lapEnabled: true };
vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => flags.lapEnabled,
}));

vi.mock("@/lib/voiceTts", async () => {
  const actual = await vi.importActual<typeof import("@/lib/voiceTts")>("@/lib/voiceTts");
  return { ...actual, speakCommunicationPhrase: vi.fn().mockResolvedValue(undefined), warmVoiceService: vi.fn() };
});

const PROFILE = {
  id: 1,
  userId: 1,
  name: "My child",
  avatar: "default-avatar.png",
  theme: "playful",
  complexityLevel: 1,
  interfaceType: "hybrid",
  sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  communicationBoard: { icons: {} },
};

const sessionLogs: unknown[] = [];
const profileReply = { status: 500 };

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

describe("ChildTablet when the child profile fails to load (V1-4)", () => {
  beforeEach(() => {
    flags.lapEnabled = true;
    sessionLogs.length = 0;
    profileReply.status = 500;
    window.history.replaceState(null, "", "/child");
    server.use(
      http.get("/api/child-profile", () =>
        profileReply.status === 200
          ? HttpResponse.json(PROFILE, { status: 200 })
          : HttpResponse.json({ message: "Internal Server Error" }, { status: profileReply.status }),
      ),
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
    flags.lapEnabled = true;
  });

  it("opens Talk on the standard board with a notice, and a tap is logged", async () => {
    render(<ChildTablet />, { wrapper: createWrapper() });

    const notice = await screen.findByRole("status", { name: "Settings" });
    expect(within(notice).getByText(/Talk is using the standard board/i)).toBeInTheDocument();
    expect(screen.queryByText("Child profile not found")).not.toBeInTheDocument();
    const row = screen.getByRole("group", { name: "Say it fast" });

    fireEvent.click(within(row).getByRole("button", { name: "No" }));

    await waitFor(() => expect(sessionLogs).toHaveLength(1));
  });

  it("offers no Playtime while the profile hasn't loaded, even from a ?mode=world link", async () => {
    window.history.replaceState(null, "", "/child?mode=world");
    render(<ChildTablet />, { wrapper: createWrapper() });

    await screen.findByRole("status", { name: "Settings" });
    expect(screen.queryByRole("button", { name: "Playtime" })).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Say it fast" })).toBeInTheDocument();
  });

  it("Try again loads the child's settings once the server recovers", async () => {
    render(<ChildTablet />, { wrapper: createWrapper() });
    const notice = await screen.findByRole("status", { name: "Settings" });

    profileReply.status = 200;
    fireEvent.click(within(notice).getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(screen.queryByRole("status", { name: "Settings" })).not.toBeInTheDocument());
    await waitFor(() => {
      expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
    });
  });

  it("a missing profile (404) still shows 'Child profile not found'", async () => {
    profileReply.status = 404;
    render(<ChildTablet />, { wrapper: createWrapper() });

    expect(await screen.findByText("Child profile not found")).toBeInTheDocument();
  });
});
