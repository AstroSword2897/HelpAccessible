/**
 * VERIFY-6: the real tablet queues no voice telemetry for a child whose caregiver hasn't consented,
 * and does once consent is on the profile (communicationBoard.voice.caregiverConsentAt).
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

const { enqueue } = vi.hoisted(() => ({ enqueue: vi.fn(async (event: unknown) => event) }));
vi.mock("@/lib/voiceTelemetryQueue", () => ({
  getVoiceTelemetryQueue: () => ({ enqueue, flush: vi.fn(async () => undefined), start: vi.fn(), setOwner: vi.fn() }),
}));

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

function profileWith(voice: Record<string, unknown>) {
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
          communicationBoard: { icons: {}, voice: { ttsMode: "browser", ...voice } },
        },
        { status: 200 },
      ),
    ),
  );
}

async function tapNo() {
  render(<ChildTablet />, { wrapper: createWrapper() });
  const row = await screen.findByRole("group", { name: "Say it fast" });
  await waitFor(() => {
    expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
  });
  fireEvent.click(within(row).getByRole("button", { name: "No" }));
}

describe("ChildTablet voice telemetry and caregiver consent (VERIFY-6)", () => {
  beforeEach(() => {
    enqueue.mockClear();
    window.history.replaceState(null, "", "/child");
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/tablet/events", () => HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 })),
      http.post("/api/session-logs", () => HttpResponse.json({ id: 1 }, { status: 201 })),
    );
  });

  it("queues no voice event for a child without consent", async () => {
    profileWith({});
    await tapNo();

    // Long enough for the tap to be logged and spoken (the session log lands first).
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("queues voice events once the caregiver has consented", async () => {
    profileWith({ caregiverConsentAt: "2026-10-01T00:00:00.000Z" });
    await tapNo();

    await waitFor(() => expect(enqueue).toHaveBeenCalled());
    expect(enqueue.mock.calls[0][0]).toMatchObject({ childId: 1 });
  });
});
