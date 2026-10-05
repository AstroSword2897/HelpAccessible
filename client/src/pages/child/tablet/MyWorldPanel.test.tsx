import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { DEFAULT_INSTRUCTIONAL_SUPPORT } from "@shared/instructional-safety/instructionalSupport";
import { MyWorldPanel } from "./MyWorldPanel";

vi.mock("@/pages/child/tablet/environments/LocationEnvironment", () => ({
  LocationEnvironment: () => <div data-testid="galaxy" />,
}));

const lap = { enabled: true };
vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => lap.enabled,
}));

const setComposeOpen = vi.fn();
const onFastSupportAction = vi.fn();

/**
 * The chrome hook is stubbed here so the Fast Support wiring can be asserted in
 * isolation. AAC presence is deliberately *not* asserted from this file — see
 * aacAlwaysAvailable.test.tsx, which runs the real chrome hook.
 */
vi.mock("@/hooks/learn-and-play/usePlayCommChrome", () => ({
  usePlayCommChrome: () => ({
    quiet: { active: false, delta: null, cssVars: undefined, toggle: vi.fn() },
    presentation: {
      talkAccess: true,
      composeAccess: true,
      audioEnabled: true,
      nonessentialAudio: "on",
    },
    composeOpen: false,
    setComposeOpen,
    composeSlot: null,
    aacShadowSlot: null,
    helpMeSayMoreSlot: null,
    liveMessage: "",
    showNeutralStop: false,
    supportPlan: { activePlan: undefined, clearContext: vi.fn() },
    onSupportGridSelect: vi.fn(),
    onFastSupportAction,
    onRepairAction: vi.fn(),
    onMoreWords: vi.fn(),
    onNeutralStopChoose: vi.fn(),
  }),
}));

function renderPanel(overrides: Partial<React.ComponentProps<typeof MyWorldPanel>> = {}) {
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
          onLearnerSupport={vi.fn()}
          {...overrides}
        />
      </Router>
    </QueryClientProvider>,
  );
}

describe("MyWorldPanel", () => {
  beforeEach(() => {
    lap.enabled = true;
    onFastSupportAction.mockReset();
    setComposeOpen.mockReset();
  });

  it("with LAP UI on, shows FastSupportTray instead of the Break/Stop strip", async () => {
    renderPanel();
    expect(await screen.findByTestId("galaxy")).toBeInTheDocument();
    expect(screen.getByTestId("fast-support-tray")).toBeInTheDocument();
    expect(screen.queryByTestId("play-comm-compose-toggle")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /break/i }));
    expect(onFastSupportAction).toHaveBeenCalled();
  });

  it("with LAP UI off, keeps the legacy Break/Stop strip", async () => {
    lap.enabled = false;
    const onLearnerSupport = vi.fn();
    renderPanel({ onLearnerSupport });
    await screen.findByTestId("galaxy");
    expect(screen.queryByTestId("fast-support-tray")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onLearnerSupport).toHaveBeenCalledWith("stop_requested", "play");
  });

  it("renders the galaxy and the lesson section on one surface", async () => {
    renderPanel();
    expect(await screen.findByTestId("galaxy")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start/i })).toBeInTheDocument();
  });

  it("with canStartGames false, Play rests but the lesson section stays", () => {
    renderPanel({ canStartGames: false });
    expect(screen.getByTestId("play-section-resting")).toBeInTheDocument();
    expect(screen.queryByTestId("galaxy")).toBeNull();
    expect(screen.getByRole("button", { name: /start/i })).toBeInTheDocument();
  });

  it("with showLessons false (simple interface), only the galaxy renders", async () => {
    renderPanel({ showLessons: false });
    expect(await screen.findByTestId("galaxy")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /start/i })).toBeNull();
  });
});
