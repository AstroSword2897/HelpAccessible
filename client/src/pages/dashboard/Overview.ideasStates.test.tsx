// V1-13 (docs/backlog/V1-13-dashboard-ideas-states-and-sos.md) at page level: "What to do next" is never an empty box,
// ideas the caregiver marked done are named with when they come back, and the dashboard has no SOS button.
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

const recs = vi.hoisted(() => ({
  state: { data: undefined as unknown, isLoading: true, isError: false },
  refetch: vi.fn(),
}));

vi.mock("@/components/layout/DashboardLayout", () => ({ DashboardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/CrisisBanner", () => ({ CrisisBanner: () => <div data-testid="crisis-banner" /> }));
vi.mock("wouter", () => ({ Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("recharts", () => Object.fromEntries(["BarChart", "Bar", "XAxis", "YAxis", "Tooltip", "ResponsiveContainer", "Cell", "PieChart", "Pie"].map((n) => [n, () => null])));
vi.mock("@/hooks/use-active-child", () => ({ useActiveChild: () => ({ children: [{ id: 5, name: "Kid" }], activeChildId: 5, setActiveChildId: vi.fn() }) }));
vi.mock("@/hooks/use-session-logs", () => ({
  useSessionLogs: () => ({ data: [], isLoading: false }),
  useSessionLogDailyCounts: () => ({ data: [] }),
}));
vi.mock("@/hooks/use-child-profile", () => ({ useChildProfile: () => ({ data: { complexityLevel: 2 }, isLoading: false }) }));
vi.mock("@/hooks/use-adaptive-state", () => ({ useAdaptiveState: () => ({ data: undefined, isLoading: false }) }));
vi.mock("@/hooks/use-skill-assessment", () => ({ useSkillAssessment: () => ({ data: null, isLoading: false }) }));
vi.mock("@/hooks/use-learner-journey", () => ({ useLearnerJourney: () => ({ data: undefined, isLoading: false }) }));
vi.mock("@/hooks/use-instructional-safety", () => ({ useInstructionalReviewQueue: () => ({ data: [] }), useDecideInstructionalReview: () => ({ isPending: false, mutate: vi.fn() }) }));
vi.mock("@/hooks/use-tablet-events-list", () => ({ useTabletEventsList: () => ({ data: [] }) }));
vi.mock("@/hooks/use-crisis-events", () => ({ useTriggerSos: () => ({ isPending: false, mutate: vi.fn() }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/use-guidance-actions", () => ({
  useGuidanceActions: () => ({ completeIdea: vi.fn(), report: vi.fn(), applyIdeas: vi.fn(), applyPending: false, applyDisabled: false, doneDisabled: false, planPending: false }),
}));
vi.mock("@/hooks/use-behavior-recommendations", () => ({
  useBehaviorRecommendations: () => ({ ...recs.state, refetch: recs.refetch }),
}));
vi.mock("@/hooks/use-behavior-phase3", () => ({
  // The three ideas the caregiver pressed Done on (the :3000 sequence of 2026-12-22).
  useBehaviorOutcomes: () => ({
    data: {
      adherence7d: { byIntervention: {} },
      recentCompletions: [
        { interventionId: "ENABLE_REGULATION_MODE", completedAt: "2026-12-22T23:33:38.324Z" },
        { interventionId: "REVIEW_SENSORY_ENVIRONMENT", completedAt: "2026-12-22T23:33:47.407Z" },
        { interventionId: "CELEBRATE_STEADY_COMMUNICATION", completedAt: "2026-12-22T23:33:49.975Z" },
      ],
    },
  }),
}));
vi.mock("@/hooks/use-outcome-reports", () => ({
  useCarePlanItems: () => ({ data: [] }),
  useOutcomeReports: () => ({ data: { reports: [], latest: [] } }),
}));
vi.mock("@/hooks/use-therapist-reviews", () => ({
  useCaregiverReviews: () => ({ data: { reviews: [] } }),
  useRequestReview: () => ({ isPending: false, mutate: vi.fn() }),
  useDecideReview: () => ({ isPending: false, mutate: vi.fn() }),
}));

import Overview from "./Overview";

const nextPart = () => {
  const section = screen.getByRole("region", { name: "This week" });
  const heading = within(section).getByText("What to do next");
  return heading.parentElement as HTMLElement;
};

const restingAfterThreeDone = {
  recommendations: [],
  patterns: [{ patternId: "ENGAGEMENT_STEADY" }, { patternId: "REGULATION_REQUESTS_FREQUENT" }],
  suppressed: [
    { interventionId: "CELEBRATE_STEADY_COMMUNICATION", reason: "cooldown", detail: "Cooldown 48h; last completed 0.2h ago", until: "2026-12-24T23:33:49.975Z" },
    { interventionId: "ENABLE_REGULATION_MODE", reason: "cooldown", detail: "Cooldown 24h; last completed 0.2h ago", until: "2026-12-23T23:33:38.324Z" },
    { interventionId: "REVIEW_SENSORY_ENVIRONMENT", reason: "cooldown", detail: "Cooldown 24h; last completed 0.2h ago", until: "2026-12-23T23:33:47.407Z" },
  ],
  measurementQuality: { status: "sufficient" },
};

describe("Overview 'What to do next' states (V1-13)", () => {
  beforeEach(() => {
    recs.refetch.mockReset();
  });

  it("says it is checking while the ideas load, instead of an empty box", () => {
    recs.state = { data: undefined, isLoading: true, isError: false };
    render(<Overview />);
    expect(within(nextPart()).getByRole("status").textContent).toBe("Checking for new ideas…");
  });

  it("says the ideas could not load, and Try again asks the server again", () => {
    recs.state = { data: undefined, isLoading: false, isError: true };
    render(<Overview />);
    const part = nextPart();
    expect(within(part).getByText("We couldn't load ideas right now. Your plan and your logs are safe.")).toBeTruthy();
    fireEvent.click(within(part).getByRole("button", { name: "Try again" }));
    expect(recs.refetch).toHaveBeenCalledTimes(1);
  });

  it("after three ideas are marked done, names each one and when it can come back", () => {
    recs.state = { data: restingAfterThreeDone, isLoading: false, isError: false };
    render(<Overview />);
    const part = nextPart();
    expect(within(part).getByText(/nothing new to suggest right now/)).toBeTruthy();
    for (const title of ["Offer the calm break on the tablet", "Check noise, light, and what's being asked", "Praise Talk use"]) {
      expect(within(part).getByText(new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: you marked this done\\. It can be suggested again from `))).toBeTruthy();
    }
    expect(part.textContent).not.toMatch(/ideas are resting for now: they were tried recently/);
    expect(part.textContent).not.toMatch(/[A-Z]{2,}_[A-Z_]+|Cooldown/);
  });

  it("has no SOS field or button, and keeps the crisis banner", () => {
    recs.state = { data: restingAfterThreeDone, isLoading: false, isError: false };
    render(<Overview />);
    expect(screen.queryByRole("button", { name: /SOS/ })).toBeNull();
    expect(screen.queryByPlaceholderText(/sent with SOS/)).toBeNull();
    expect(screen.queryByText(/Optional note for SOS/)).toBeNull();
    expect(screen.getByTestId("crisis-banner")).toBeTruthy();
  });
});
