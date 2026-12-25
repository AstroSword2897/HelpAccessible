/**
 * Simulated user flows on the child tablet: load profile, tap AAC buttons,
 * verify session logs. Results are written to test-results/ via flowLogger.
 */
import React from "react";
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import ChildTablet from "./ChildTablet";
// D-2: the avatar is drawn locally from the child's initial; the name is never sent in a URL.
import { avatarSrcForProfile } from "../../components/child/AvatarPicker";
import { server } from "../../../../test/setup";
import { clearFlowLogs, logFlowEvent, writeFlowSummary } from "../../../../test/lib/flowLogger";
import { activeBoardStorageKey } from "./tablet/constants";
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

const sessionLogRequests: { body: unknown; at: string }[] = [];
/** Survives beforeEach clears — used for final summary */
const allSessionLogRequests: { body: unknown; at: string; test: string }[] = [];

function installTabletHandlers(opts?: { withAssessment?: boolean }) {
  server.use(
    http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
    http.get("/api/skill-assessment", () =>
      opts?.withAssessment
        ? HttpResponse.json(
            {
              id: 1,
              childId: 1,
              domainScores: {
                communication: 1,
                social: 2,
                adaptive: 3,
                play: 3,
              },
              supportLevel: 2,
              recommendedComplexity: 2,
              freeResponseData: null,
              aiSummary: null,
              completedAt: new Date().toISOString(),
            },
            { status: 200 },
          )
        : HttpResponse.json(null, { status: 200 }),
    ),
    http.post("/api/tablet/events", async () =>
      HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 }),
    ),
    http.post("/api/session-logs", async ({ request }) => {
      const body = await request.json();
      const row = { body, at: new Date().toISOString() };
      sessionLogRequests.push(row);
      allSessionLogRequests.push({ ...row, test: "shared_handlers" });
      const b = body as Record<string, unknown>;
      return HttpResponse.json(
        {
          id: sessionLogRequests.length,
          childId: b.childId,
          eventType: b.eventType,
          details: b.details,
          isCorrect: b.isCorrect ?? null,
          responseTimeMs: b.responseTimeMs ?? null,
          createdAt: new Date().toISOString(),
        },
        { status: 201 },
      );
    }),
  );
}

describe("ChildTablet user flows (functional)", () => {
  beforeEach(() => {
    clearFlowLogs();
    sessionLogRequests.length = 0;
    speakCommunicationPhrase.mockReset();
    speakCommunicationPhrase.mockResolvedValue(undefined);
    logFlowEvent({ phase: "setup", action: "reset MSW session log capture" });
    // Mode URL sync writes ?mode= into history; isolate tests from each other.
    window.history.replaceState(null, "", "/child");
    localStorage.removeItem(activeBoardStorageKey(1));
  });

  afterAll(() => {
    writeFlowSummary({
      suite: "ChildTablet.functional.test.tsx",
      totalSessionLogRequestsThisRun: allSessionLogRequests.length,
      lastBodies: allSessionLogRequests.slice(-8),
      eventTypesSeen: Array.from(
        new Set(allSessionLogRequests.map((r) => (r.body as { eventType?: string })?.eventType)),
      ),
    });
  });

  it("user sees Talk tile grid and tapping a tile POSTs session log with childId 1", async () => {
    const t0 = performance.now();
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/tablet/events", async () =>
        HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 }),
      ),
      http.post("/api/session-logs", async ({ request }) => {
        const body = await request.json();
        const row = { body, at: new Date().toISOString() };
        sessionLogRequests.push(row);
        allSessionLogRequests.push({ ...row, test: "tap_need_communication" });
        const b = body as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: sessionLogRequests.length,
            childId: b.childId,
            eventType: b.eventType,
            details: b.details,
            isCorrect: b.isCorrect ?? null,
            responseTimeMs: b.responseTimeMs ?? null,
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        );
      }),
    );

    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /help me please/i })).toBeInTheDocument();
    });
    // Wait until child profile query settled — otherwise createLog bails (no childId) and no POST runs
    await waitFor(() => {
      expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
    });
    expect(screen.getByTestId("tablet-live-region")).toBeInTheDocument();
    logFlowEvent({
      phase: "communicate",
      action: "grid visible",
      outcome: "pass",
      detail: { buttonsFound: true },
      durationMs: Math.round(performance.now() - t0),
    });

    const tile = screen.getByRole("button", { name: /help me please/i });
    fireEvent.click(tile);

    await waitFor(() => expect(sessionLogRequests.length).toBeGreaterThan(0));
    await waitFor(() => expect(speakCommunicationPhrase).toHaveBeenCalledWith(
      "Help me please",
      expect.any(String),
      expect.objectContaining({ childId: 1 }),
    ));
    const last = sessionLogRequests[sessionLogRequests.length - 1]?.body as Record<string, unknown>;
    expect(last?.eventType).toBe("communication");
    expect(last?.childId).toBe(1);
    expect(String(last?.details ?? "")).toMatch(/help me please/i);

    logFlowEvent({
      phase: "communicate",
      action: "tap need / want",
      outcome: "pass",
      detail: { eventType: last?.eventType, childId: last?.childId },
    });
  });

  it("user opens My World without assessment — sees locked lesson state and assessment CTA", async () => {
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/tablet/events", async () =>
        HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 }),
      ),
      http.post("/api/session-logs", async ({ request }) => {
        const body = await request.json();
        const row = { body, at: new Date().toISOString() };
        sessionLogRequests.push(row);
        allSessionLogRequests.push({ ...row, test: "learn_tab_other" });
        const b = body as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: sessionLogRequests.length,
            childId: b.childId,
            eventType: b.eventType,
            details: b.details,
            isCorrect: b.isCorrect ?? null,
            responseTimeMs: b.responseTimeMs ?? null,
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        );
      }),
    );

    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
    });
    fireEvent.click(screen.getByRole("button", { name: /playtime/i }));

    await waitFor(() => {
      expect(screen.getByText(/lessons unlock after assessment/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: /skill assessment/i })).toHaveAttribute("href", "/assessment");

    logFlowEvent({
      phase: "learn",
      action: "locked without assessment",
      outcome: "pass",
      detail: { hasCta: true },
    });
  });

  it("with assessment, Talk still shows the communication tile grid", async () => {
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () =>
        HttpResponse.json(
          {
            id: 1,
            childId: 1,
            domainScores: {
              communication: 1,
              social: 2,
              adaptive: 3,
              play: 3,
            },
            supportLevel: 2,
            recommendedComplexity: 2,
            freeResponseData: null,
            aiSummary: null,
            completedAt: new Date().toISOString(),
          },
          { status: 200 },
        ),
      ),
      http.post("/api/session-logs", async ({ request }) => {
        const body = await request.json();
        const row = { body, at: new Date().toISOString() };
        sessionLogRequests.push(row);
        allSessionLogRequests.push({ ...row, test: "assessment_hint_view" });
        const b = body as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: sessionLogRequests.length,
            childId: b.childId,
            eventType: b.eventType,
            details: b.details,
            isCorrect: b.isCorrect ?? null,
            responseTimeMs: b.responseTimeMs ?? null,
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        );
      }),
    );

    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /help me please/i })).toBeInTheDocument();
    });
    logFlowEvent({
      phase: "communicate",
      action: "communication grid visible with assessment",
      outcome: "pass",
    });
  });

  it("crisis safety signal runs before TTS and TTS throw does not block crisis", async () => {
    let resolveCrisis!: (value: { message: string }) => void;
    const crisisStarted = vi.fn();
    const crisisPromise = new Promise<{ message: string }>((resolve) => {
      resolveCrisis = resolve;
    });

    installTabletHandlers();
    server.use(
      http.post("/api/crisis/child-signal", async () => {
        crisisStarted();
        return HttpResponse.json(await crisisPromise, { status: 200 });
      }),
    );

    localStorage.setItem(activeBoardStorageKey(1), "mental-health");
    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
    });

    fireEvent.click(screen.getByRole("button", { name: /mental health/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /who & subjects/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /who & subjects/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /not safe/i })).toBeInTheDocument();
    });

    speakCommunicationPhrase.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          setTimeout(() => reject(new Error("tts boom")), 0);
        }),
    );

    fireEvent.click(screen.getByRole("button", { name: /not safe/i }));

    await waitFor(() => expect(crisisStarted).toHaveBeenCalled());
    expect(speakCommunicationPhrase).not.toHaveBeenCalled();

    resolveCrisis({ message: "Your message was recorded for your grown-up." });

    await waitFor(() => expect(speakCommunicationPhrase).toHaveBeenCalled());
    // TTS rejection must not surface as an unhandled failure after crisis completes.
    await waitFor(() => expect(speakCommunicationPhrase).toHaveBeenCalledTimes(1));

    logFlowEvent({
      phase: "crisis",
      action: "crisis-before-TTS",
      outcome: "pass",
    });
  });

  it("My World then Talk updates mode query string", async () => {
    installTabletHandlers({ withAssessment: true });
    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
    });

    fireEvent.click(screen.getByRole("button", { name: /playtime/i }));
    await waitFor(() => {
      expect(window.location.search).toMatch(/mode=world/);
    });

    fireEvent.click(screen.getByRole("button", { name: /^talk$/i }));
    await waitFor(() => {
      expect(window.location.search).toMatch(/mode=talk/);
    });

    logFlowEvent({
      phase: "modes",
      action: "My World→Talk URL sync",
      outcome: "pass",
    });
  });

  it("Talk tab and tiles stay when adaptive contract is MINIMAL_OVERLOAD", async () => {
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/tablet/events", async () =>
        HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 }),
      ),
      // The real server answers an adaptive event with the same child state GET returns (2026-10-28: the tablet now
      // sends SESSION_STARTED on open, so the POST response must match this test's overload state too).
      http.get("/api/adaptive/state", () =>
        HttpResponse.json(
          {
            snapshot: {
              childId: 1,
              schemaVersion: 2,
              sequenceNumber: 1,
              state: {
                schemaVersion: 2,
                communicationAccess: 0.3,
                regulationStability: 0.15,
                sensoryLoad: { sound: 0.95, visual: 0.2, haptic: 0.2 },
                presentationPacePreset: 0.5,
                executiveFunctionSupportNeed: 0.7,
                interactionTolerance: 0.6,
                transitionReadiness: 0.7,
                sessionDemand: 0.2,
                supports: {
                  audioEnabled: true,
                  vibrationEnabled: true,
                  visualFeedbackEnabled: true,
                  choiceLimitCap: 2,
                },
              },
              lastEventId: "overload-1",
              lastEventType: "SENSORY_OVERLOAD_DETECTED",
              createdAtMs: 1_717_000_000_000,
            },
            uiContract: {
              childId: 1,
              schemaVersion: 2,
              landscape: "MINIMAL_OVERLOAD",
              interactionDensity: "low",
              sensoryIntensity: "low",
              allowedActions: ["communicate", "playVoice", "exitRegulationMode"],
              forbiddenActions: ["startPrompts", "startGames", "openAsl"],
              visibleModes: ["communicate"],
              maxSimultaneousChoices: 2,
              singleFocus: true,
              transitionGate: true,
              communicationAlwaysAvailable: true,
              audioEnabled: true,
              vibrationEnabled: true,
              visualFeedbackEnabled: true,
              metrics: {
                sessionLoadScore: 0.9,
                stabilityIndex: 0.2,
                adaptationConsistencyScore: 0.6,
                communicationSuccessRate: 0.3,
                safetyViolationCount: 0,
              },
            },
            audit: null,
          },
          { status: 200 },
        ),
      ),
      http.post("/api/adaptive/event", () =>
        HttpResponse.json(
          {
            snapshot: {
              childId: 1,
              schemaVersion: 2,
              sequenceNumber: 1,
              state: {
                schemaVersion: 2,
                communicationAccess: 0.3,
                regulationStability: 0.15,
                sensoryLoad: { sound: 0.95, visual: 0.2, haptic: 0.2 },
                presentationPacePreset: 0.5,
                executiveFunctionSupportNeed: 0.7,
                interactionTolerance: 0.6,
                transitionReadiness: 0.7,
                sessionDemand: 0.2,
                supports: {
                  audioEnabled: true,
                  vibrationEnabled: true,
                  visualFeedbackEnabled: true,
                  choiceLimitCap: 2,
                },
              },
              lastEventId: "overload-1",
              lastEventType: "SENSORY_OVERLOAD_DETECTED",
              createdAtMs: 1_717_000_000_000,
            },
            uiContract: {
              childId: 1,
              schemaVersion: 2,
              landscape: "MINIMAL_OVERLOAD",
              interactionDensity: "low",
              sensoryIntensity: "low",
              allowedActions: ["communicate", "playVoice", "exitRegulationMode"],
              forbiddenActions: ["startPrompts", "startGames", "openAsl"],
              visibleModes: ["communicate"],
              maxSimultaneousChoices: 2,
              singleFocus: true,
              transitionGate: true,
              communicationAlwaysAvailable: true,
              audioEnabled: true,
              vibrationEnabled: true,
              visualFeedbackEnabled: true,
              metrics: {
                sessionLoadScore: 0.9,
                stabilityIndex: 0.2,
                adaptationConsistencyScore: 0.6,
                communicationSuccessRate: 0.3,
                safetyViolationCount: 0,
              },
            },
            audit: null,
          },
          { status: 200 },
        ),
      ),
      http.post("/api/session-logs", async ({ request }) => {
        const body = await request.json();
        const row = { body, at: new Date().toISOString() };
        sessionLogRequests.push(row);
        allSessionLogRequests.push({ ...row, test: "overload_talk_stays" });
        const b = body as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: sessionLogRequests.length,
            childId: b.childId,
            eventType: b.eventType,
            details: b.details,
            isCorrect: b.isCorrect ?? null,
            responseTimeMs: b.responseTimeMs ?? null,
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        );
      }),
    );

    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /help me please/i })).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
    });

    expect(screen.getByRole("button", { name: /^talk$/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^learn$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^play$/i })).not.toBeInTheDocument();
    // The merged tab must obey the same overload rule as the two it replaced.
    // AAC_ALWAYS_AVAILABLE is satisfied by the Talk board in this landscape.
    expect(screen.queryByRole("button", { name: /playtime/i })).not.toBeInTheDocument();
    const adaptiveGuidance = screen.getByText(/first choose a board/i);
    expect(adaptiveGuidance).toBeInTheDocument();
    expect(adaptiveGuidance.closest("[data-adaptive-assistance]")).toHaveAttribute(
      "data-adaptive-support-level",
      "3",
    );
    expect(adaptiveGuidance.closest("[data-adaptive-assistance]")).toHaveAttribute(
      "data-adaptive-template",
      "step-by-step",
    );
    expect(adaptiveGuidance.closest("[data-adaptive-support-level]")).toHaveAttribute(
      "data-adaptive-support-level",
      "3",
    );

    fireEvent.click(screen.getByRole("button", { name: /help me please/i }));
    await waitFor(() => expect(sessionLogRequests.length).toBeGreaterThan(0));
    const last = sessionLogRequests[sessionLogRequests.length - 1]?.body as Record<string, unknown>;
    expect(last?.eventType).toBe("communication");
    expect(last?.childId).toBe(1);

    logFlowEvent({
      phase: "communicate",
      action: "Talk stays under MINIMAL_OVERLOAD",
      outcome: "pass",
    });
  });

  it("refresh with mode=world keeps My World tab active", async () => {
    installTabletHandlers({ withAssessment: true });
    window.history.replaceState(null, "", "/child?mode=world");
    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /playtime/i })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    });
    expect(window.location.search).toMatch(/mode=world/);

    logFlowEvent({
      phase: "modes",
      action: "refresh mode=world persistence",
      outcome: "pass",
    });
  });

  it.each(["games", "play", "learn", "prompts"])(
    "legacy deep link ?mode=%s still lands on My World",
    async (legacyMode) => {
      installTabletHandlers({ withAssessment: true });
      window.history.replaceState(null, "", `/child?mode=${legacyMode}`);
      render(<ChildTablet />, { wrapper: createWrapper() });

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /playtime/i })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
      });

      logFlowEvent({
        phase: "modes",
        action: `legacy alias mode=${legacyMode}`,
        outcome: "pass",
      });
    },
  );
});
