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
vi.mock("@/hooks/use-adaptive-state", () => ({ useAdaptiveState: () => stable.empty }));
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
afterEach(() => vi.unstubAllGlobals());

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

  it("offers \"Make your own icons\" as its own section, not inside the voice settings (V1-9)", async () => {
    renderPage();
    const section = await screen.findByRole("region", { name: "Make your own icons" });
    expect(within(section).getByLabelText("Upload a photo or picture")).toBeInTheDocument();
    // On a computer, Take a photo opens the camera window, so it's a button rather than a file input.
    expect(within(section).getByRole("button", { name: "Take a photo" })).toBeInTheDocument();
    const boards = screen.getByRole("region", { name: "Child tablet — communication boards" });
    expect(within(boards).queryByLabelText("Upload a photo or picture")).not.toBeInTheDocument();
    // Straight after the board settings.
    expect(boards.nextElementSibling).toBe(section);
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
