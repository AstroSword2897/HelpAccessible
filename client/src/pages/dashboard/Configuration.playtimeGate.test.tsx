/**
 * 3.10 / AUDIT-029: Playtime is off in V1, so the Configuration page offers no Playtime settings with the flag off.
 * Renders the real page; data hooks and heavy panels are stubbed, and the Playtime card is a marker.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { Router } from "wouter";

const isLearnAndPlayUiEnabled = vi.hoisted(() => vi.fn(() => false));
// Hook results must be the same object on every render, as React Query gives: the page re-seeds its form whenever
// `profile` changes identity, so a fresh object per call would re-render forever.
const stable = vi.hoisted(() => {
  const noop = () => {};
  const asyncNoop = async () => ({});
  return {
    activeChild: { activeChildId: 1, activeChild: { id: 1, name: "Kid" }, children: [{ id: 1, name: "Kid" }], setActiveChildId: noop },
    profile: {
      isLoading: false,
      data: {
        id: 1,
        userId: 1,
        name: "Kid",
        avatar: "a.png",
        theme: "calm",
        complexityLevel: 1,
        interfaceType: "hybrid",
        sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
        communicationBoard: {},
        playtimeEnabled: true,
      },
    },
    mutation: { mutate: noop, mutateAsync: asyncNoop, isPending: false },
    assessment: {
      data: {
        id: 9,
        childId: 1,
        domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
        supportLevel: 2,
        recommendedComplexity: 2,
        completedAt: "2026-12-08T12:00:00.000Z",
      },
      isLoading: false,
    },
    empty: { data: undefined, isLoading: false },
    // A full UI contract: the old "Adaptive engine baseline" card would have shown these engine values (V1-17).
    adaptive: {
      isLoading: false,
      data: {
        uiContract: {
          landscape: "minimal_overload",
          visibleModes: ["talk"],
          maxSimultaneousChoices: 2,
          allowedActions: ["speak"],
          singleFocus: true,
          transitionGate: true,
          metrics: { sessionLoadScore: 0.42 },
        },
      },
    },
    toast: { toast: noop },
  };
});

vi.mock("@/lib/learn-and-play/featureFlag", () => ({ isLearnAndPlayUiEnabled: () => isLearnAndPlayUiEnabled() }));
vi.mock("@/components/layout/DashboardLayout", () => ({ DashboardLayout: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/dashboard/PlaytimeSettingsCard", () => ({ PlaytimeSettingsCard: () => <div>PLAYTIME SETTINGS CARD</div> }));
vi.mock("@/components/voice/PronunciationOverridesPanel", () => ({ PronunciationOverridesPanel: () => null }));
vi.mock("@/components/behavior/LearnerProfilePanel", () => ({ LearnerProfilePanel: () => null }));
vi.mock("@/components/voice/VoiceEnrollmentWizard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/voice/VoiceEnrollmentWizard")>()),
  VoiceEnrollmentWizard: () => null,
}));
vi.mock("@/hooks/use-active-child", () => ({ useActiveChild: () => stable.activeChild }));
vi.mock("@/hooks/use-child-profile", () => ({
  useChildProfile: () => stable.profile,
  useUpdateChildProfile: () => stable.mutation,
}));
const adaptiveStateResult = vi.hoisted(() => ({ current: "empty" as "empty" | "adaptive" }));
vi.mock("@/hooks/use-adaptive-state", () => ({ useAdaptiveState: () => stable[adaptiveStateResult.current] }));
vi.mock("@/hooks/use-parental-controls", () => ({
  useParentalControls: () => stable.empty,
  useSetParentalPin: () => stable.mutation,
  useUpdateParentalControlsSettings: () => stable.mutation,
}));
vi.mock("@/hooks/use-skill-assessment", () => ({
  useSkillAssessment: () => stable.assessment,
  useSubmitSkillAssessment: () => stable.mutation,
}));
vi.mock("@/hooks/use-voice-sample-delete", () => ({ useVoiceSampleDelete: () => stable.mutation }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => stable.toast }));

import Configuration from "./Configuration";

beforeEach(() => {
  // The page probes voice health on mount; answer "not configured" without touching the network.
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ configured: false, reachable: false }), { status: 200 })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  adaptiveStateResult.current = "empty";
});

const renderPage = () =>
  render(
    <Router>
      <Configuration />
    </Router>,
  );

describe("Configuration offers Playtime settings only when Learn & Play is on (3.10)", () => {
  it("with the flag off there is no Playtime settings card, while the rest of the page renders", async () => {
    isLearnAndPlayUiEnabled.mockReturnValue(false);
    renderPage();
    // The page rendered with the child's data (the name appears in the child picker and the name field).
    expect((await screen.findAllByDisplayValue("Kid")).length).toBeGreaterThan(0);
    expect(screen.queryByText("PLAYTIME SETTINGS CARD")).not.toBeInTheDocument();
  });

  it("control: with the flag on, the Playtime settings card is offered", async () => {
    isLearnAndPlayUiEnabled.mockReturnValue(true);
    renderPage();
    expect(await screen.findByText("PLAYTIME SETTINGS CARD")).toBeInTheDocument();
  });

  it("shows the caregiver questionnaire as a correctable summary, not spectrum placement", async () => {
    renderPage();
    expect(await screen.findByText("Setup questionnaire summary")).toBeInTheDocument();
    const tabletComplexity = screen.getByRole("group", { name: /Tablet complexity/i });
    expect(within(tabletComplexity).getByText("Assessment recommends")).toBeInTheDocument();
    expect(within(tabletComplexity).getByText("Level 2")).toBeInTheDocument();
    expect(within(tabletComplexity).getByText("Tablet uses")).toBeInTheDocument();
    expect(within(tabletComplexity).getByText("Level 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Correct or retake answers/i })).toBeInTheDocument();
    expect(screen.queryByText(/spectrum placement/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Support level/i)).not.toBeInTheDocument();
  });
});

describe("V1-17: settings say in one plain sentence how the tablet adapts, and link to Progress", () => {
  const SENTENCE = /The tablet adjusts as your child uses it, and you can see how they are doing in/;

  it("shows the sentence, with Progress linking to the Progress page", async () => {
    renderPage();
    const sentence = await screen.findByText(SENTENCE);
    const link = within(sentence).getByRole("link", { name: "Progress" });
    expect(link).toHaveAttribute("href", "/dashboard/progress");
  });

  it("the old engine card is gone: no heading, no empty-state line, no See why", async () => {
    renderPage();
    await screen.findByText(SENTENCE);
    expect(screen.queryByText("Adaptive engine baseline")).not.toBeInTheDocument();
    expect(screen.queryByText(/to see how the tablet will adapt/i)).not.toBeInTheDocument();
    expect(screen.queryByText("What happens when I save?")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /See why/i })).not.toBeInTheDocument();
  });

  it("shows no engine values even when the tablet's adaptive state is available", async () => {
    adaptiveStateResult.current = "adaptive";
    renderPage();
    await screen.findByText(SENTENCE);
    for (const word of ["Landscape", "Visible Modes", "Max Choices", "minimal overload", /Allowed actions/, /Single focus/, /Transition gate/, /Session load/, "0.42"]) {
      expect(screen.queryByText(word)).not.toBeInTheDocument();
    }
  });
});
