/**
 * AAC_ALWAYS_AVAILABLE — Phase 1, Invariant 1.
 *
 * On every LAP-enabled child-facing surface, the Fast Support tray is present
 * and interactive (Break / Stop / Help / …). It may never be gated on composer
 * visibility, adaptive state, lesson/game state, or calm-mode defaults.
 *
 * Core 40 is opt-in via Compose only; the always-on surface is Fast Support.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import type { Prompt } from "@shared/schema";
import { DEFAULT_INSTRUCTIONAL_SUPPORT } from "@shared/instructional-safety/instructionalSupport";
import { MyWorldPanel } from "@/pages/child/tablet/MyWorldPanel";
import { PlayLayout } from "@/components/learn-and-play/PlayLayout";

const flags = { lapEnabled: true };
vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => flags.lapEnabled,
}));

vi.mock("@/pages/child/tablet/environments/LocationEnvironment", () => ({
  LocationEnvironment: () => <div data-testid="galaxy" />,
}));

const contract: { data: unknown } = { data: null };
vi.mock("@/hooks/use-adaptive-state", () => ({
  useAdaptiveUiContract: () => contract,
}));

vi.mock("@/hooks/use-active-child", () => ({
  useActiveChild: () => ({ activeChildId: 1, setActiveChildId: vi.fn() }),
}));

vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ children: [{ id: 1, name: "Ada" }] }),
}));

vi.mock("@/lib/voiceTts", () => ({
  speakBrowserText: vi.fn().mockResolvedValue(undefined),
}));

const prompt: Prompt = {
  id: 1,
  skillCategory: "communication",
  promptText: "Ask for help",
  options: ["Help", "Stop", "Hello"],
  expectedResponse: "Help",
  complexityLevel: 1,
  isActive: true,
};

function renderMyWorld(overrides: Partial<React.ComponentProps<typeof MyWorldPanel>> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Router>
        <MyWorldPanel
          reduceMotion
          childId={1}
          canStartGames
          showLessons
          hasAssessment
          lessonActive={false}
          activePrompt={undefined}
          lessonPrompts={[]}
          lessonIndex={0}
          lessonFeedback={null}
          isBusy={false}
          canStartPrompts
          instructionalSupport={DEFAULT_INSTRUCTIONAL_SUPPORT}
          onStartLesson={vi.fn()}
          onSubmitAnswer={vi.fn()}
          onAdvance={vi.fn()}
          {...overrides}
        />
      </Router>
    </QueryClientProvider>,
  );
}

async function expectFastSupportPresentAndInteractive() {
  const tray = await screen.findByTestId("fast-support-tray");
  const buttons = within(tray).getAllByRole("button");
  expect(buttons.length).toBeGreaterThanOrEqual(4);
  await waitFor(() => {
    for (const button of buttons) {
      expect(button).toBeEnabled();
    }
  });
  return tray;
}

describe("AAC_ALWAYS_AVAILABLE", () => {
  beforeEach(() => {
    flags.lapEnabled = true;
    contract.data = null;
    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("My World with the composer closed still exposes Fast Support", async () => {
    renderMyWorld();
    await expectFastSupportPresentAndInteractive();
    expect(screen.queryByTestId("communication-composer")).toBeNull();
    expect(screen.queryByTestId("core40-drawer")).toBeNull();
  });

  it("My World with canStartGames false keeps Fast Support while Play rests", async () => {
    renderMyWorld({ canStartGames: false });
    expect(screen.getByTestId("play-section-resting")).toBeInTheDocument();
    await expectFastSupportPresentAndInteractive();
  });

  it("My World with a lesson running keeps Fast Support", async () => {
    renderMyWorld({
      lessonActive: true,
      activePrompt: prompt,
      lessonPrompts: [prompt],
    });
    await expectFastSupportPresentAndInteractive();
  });

  it("My World with an empty adaptive allowedActions set keeps Fast Support", async () => {
    contract.data = {
      allowedActions: [],
      forbiddenActions: [],
      visibleModes: ["communicate"],
      audioEnabled: true,
      vibrationEnabled: true,
      visualFeedbackEnabled: true,
      interactionDensity: "low",
      sensoryIntensity: "low",
      singleFocus: true,
      transitionGate: true,
      communicationAlwaysAvailable: true,
      maxSimultaneousChoices: 1,
    };
    renderMyWorld({ canStartGames: false, canStartPrompts: false });
    await expectFastSupportPresentAndInteractive();
  });

  it("PlayLayout with the composer closed still exposes Fast Support", async () => {
    render(
      <Router>
        <PlayLayout>
          <div>domain</div>
        </PlayLayout>
      </Router>,
    );
    expect(screen.queryByTestId("play-comm-compose-toggle")).toBeNull();
    expect(screen.queryByTestId("communication-composer")).toBeNull();
    // Core 40 / AAC shadow row is opt-in via Compose only (ADR 006); always-on is Fast Support.
    expect(screen.queryByTestId("aac-shadow-row")).toBeNull();
    await expectFastSupportPresentAndInteractive();
  });

  it("negative control: with the LAP UI flag off there is no Fast Support tray", async () => {
    flags.lapEnabled = false;
    renderMyWorld();
    expect(screen.queryByTestId("fast-support-tray")).toBeNull();
    expect(screen.queryByTestId("play-comm-compose-toggle")).toBeNull();
  });
});
