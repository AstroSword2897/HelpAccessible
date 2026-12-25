// Consolidation package 4 (docs/behavior/CAREGIVER_GUIDANCE.md §1) at page level: Overview has one "This week" section
// in place of three advice surfaces, sets no usage target, and shows an idea that is in the plan once (in the plan).
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

const done = vi.hoisted(() => ({ completeIdea: vi.fn(), report: vi.fn(), applyIdeas: vi.fn() }));

vi.mock("@/components/layout/DashboardLayout", () => ({ DashboardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/CrisisBanner", () => ({ CrisisBanner: () => null }));
vi.mock("wouter", () => ({ Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("recharts", () => Object.fromEntries(["BarChart", "Bar", "XAxis", "YAxis", "Tooltip", "ResponsiveContainer", "Cell", "PieChart", "Pie"].map((n) => [n, () => null])));
vi.mock("@/hooks/use-active-child", () => ({ useActiveChild: () => ({ children: [{ id: 5, name: "Kid" }], activeChildId: 5, setActiveChildId: vi.fn() }) }));
vi.mock("@/hooks/use-session-logs", () => ({
  useSessionLogs: () => ({ data: [], isLoading: false }),
  useSessionLogDailyCounts: () => ({ data: [] }),
}));
vi.mock("@/hooks/use-child-profile", () => ({ useChildProfile: () => ({ data: { complexityLevel: 2 }, isLoading: false }) }));
vi.mock("@/hooks/use-adaptive-state", () => ({ useAdaptiveState: () => ({ data: undefined, isLoading: false }) }));
vi.mock("@/hooks/use-skill-assessment", () => ({
  useSkillAssessment: () => ({
    data: { supportLevel: 2, domainScores: { communication: 30 }, recommendedComplexity: 2, completedAt: "2026-11-01T00:00:00.000Z" },
    isLoading: false,
  }),
}));
vi.mock("@/hooks/use-learner-journey", () => ({
  useLearnerJourney: () => ({
    data: { feedback: { windowSummary: "Four sessions logged.", skillFeedback: [], nextStepRecommendations: [{ stepId: "s", label: "A journey next step", rationale: "r" }] } },
    isLoading: false,
  }),
}));
vi.mock("@/hooks/use-instructional-safety", () => ({ useInstructionalReviewQueue: () => ({ data: [] }), useDecideInstructionalReview: () => ({ isPending: false, mutate: vi.fn() }) }));
vi.mock("@/hooks/use-tablet-events-list", () => ({ useTabletEventsList: () => ({ data: [] }) }));
vi.mock("@/hooks/use-crisis-events", () => ({ useTriggerSos: () => ({ isPending: false, mutate: vi.fn() }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/use-guidance-actions", () => ({
  useGuidanceActions: () => ({ ...done, applyPending: false, applyDisabled: false, doneDisabled: false, planPending: false }),
}));

const rec = (interventionId: string, title: string, triggeredByPatterns: string[] = []) => ({
  rank: 1,
  interventionId,
  title,
  caregiverAction: `${title} action`,
  href: "/child",
  triggeredByPatterns,
  eligible: true,
});
// GUIDE-1: the engine's own sentences, as the recommendations response carries them.
const TAG_SENTENCE = 'The "transition" tag appears on 4 high-intensity entries (rated high or tagged as intense).';
const SEVERITY_SENTENCE = "High-severity rate 67% (4/6) vs prior 0% (0/2).";
const detected = [
  { patternId: "HIGH_CONTEXT_TAG_LOAD", severity: "watch", confidence: 0.68, title: "Context signal: transition", summary: TAG_SENTENCE, evidence: { windowDays: 28 } },
  { patternId: "SEVERITY_RISING", severity: "watch", confidence: 0.6, title: "Rising high-severity rate", summary: SEVERITY_SENTENCE, evidence: { windowDays: 28 } },
];
vi.mock("@/hooks/use-behavior-recommendations", () => ({
  useBehaviorRecommendations: () => ({
    data: {
      recommendations: [
        rec("PRE_TRANSITION_VISUAL_SCHEDULE", "Idea already in the plan", ["SEVERITY_RISING"]),
        rec("ENABLE_REGULATION_MODE", "A new idea", ["HIGH_CONTEXT_TAG_LOAD", "INTERACTION_DATA_GAP"]),
      ],
      patterns: detected,
      suppressed: [],
    },
    isLoading: false,
  }),
}));
vi.mock("@/hooks/use-behavior-phase3", () => ({
  // The idea was just marked done: it rests (no adherence entry) but is in the 7-day list.
  useBehaviorOutcomes: () => ({
    data: { adherence7d: { byIntervention: {} }, recentCompletions: [{ interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", completedAt: "2026-11-23T10:00:00.000Z" }] },
  }),
}));
vi.mock("@/hooks/use-outcome-reports", () => ({
  useCarePlanItems: () => ({
    data: [{ id: 9, interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", goalText: "Use the picture schedule", reviewDate: "2026-12-01T00:00:00.000Z", status: "active" }],
  }),
  useOutcomeReports: () => ({ data: { reports: [], latest: [] } }),
}));

const reviews = vi.hoisted(() => ({ list: [] as unknown[], ask: vi.fn(), decide: vi.fn() }));
vi.mock("@/hooks/use-therapist-reviews", () => ({
  useCaregiverReviews: () => ({ data: { reviews: reviews.list } }),
  useRequestReview: () => ({ isPending: false, mutate: reviews.ask }),
  useDecideReview: () => ({ isPending: false, mutate: reviews.decide }),
}));

import Overview from "./Overview";

describe("Overview caregiver guidance (package 4)", () => {
  it("has one 'This week' section and none of the old advice surfaces", () => {
    render(<Overview />);
    expect(screen.getAllByRole("region", { name: "This week" })).toHaveLength(1);
    expect(screen.queryByText("Your weekly support plan")).toBeNull();
    expect(screen.queryByText("Learner journey")).toBeNull();
    expect(screen.queryByText("A journey next step")).toBeNull();
    expect(screen.getByText("Four sessions logged.")).toBeTruthy();
  });

  it("sets no Talk or activity target", () => {
    const { container } = render(<Overview />);
    expect(container.textContent).not.toMatch(/aim for|uses this week|Practice Talk|Start a short Learn lesson|power this dashboard/i);
  });

  it("shows an idea in the plan once, under 'In your plan', and lists only the new idea under 'What to do next'", () => {
    render(<Overview />);
    const section = screen.getByRole("region", { name: "This week" });
    expect(within(section).getAllByText("Show what's coming before a change")).toHaveLength(1);
    expect(within(section).queryByText("Idea already in the plan")).toBeNull();
    expect(within(section).getByText("A new idea")).toBeTruthy();
    expect(within(section).getByRole("group", { name: /How did it go with Show what's coming before a change/ })).toBeTruthy();
  });

  it("an idea in the plan keeps its 'Last done' right after Done and its source note (review findings 1, 3)", () => {
    render(<Overview />);
    const item = screen.getByRole("listitem", { name: "Show what's coming before a change" });
    expect(within(item).getByText(/Last done: Mon, Nov 23/)).toBeTruthy();
    expect(within(item).getByText(/Suggested by AuXel's rules/)).toBeTruthy();
  });

  it("a new idea's 'Why we suggest this' is the engine's sentence, with the plain name only for a pattern not detected (GUIDE-1)", () => {
    render(<Overview />);
    const card = screen.getByRole("listitem", { name: "A new idea" });
    expect(card.textContent).toContain(`Why we suggest this: ${TAG_SENTENCE.slice(0, -1)}; `);
    expect(within(card).queryByText(/one of your context tags often comes with high-intensity moments/)).toBeNull();
    // INTERACTION_DATA_GAP triggered the idea but is not in `patterns`: its plain name is the fallback.
    expect(card.textContent).toContain("the moments you logged and the tablet use happened at different times");
    expect(card.textContent).not.toMatch(/INTERACTION_DATA_GAP|HIGH_CONTEXT_TAG_LOAD/);
  });

  it("a plan item's 'Why we suggest this' is the engine's sentence (GUIDE-1)", () => {
    render(<Overview />);
    const item = screen.getByRole("listitem", { name: "Show what's coming before a change" });
    expect(item.textContent).toContain(`Why we suggest this: ${SEVERITY_SENTENCE.slice(0, -1)}`);
    expect(item.textContent).not.toMatch(/more of the moments you logged were high intensity/);
  });

  it("'What we've seen' lists each detected pattern's title and the engine's sentence (GUIDE-1)", () => {
    render(<Overview />);
    const section = screen.getByRole("region", { name: "This week" });
    const seen = within(section).getByRole("list", { name: "What the logs show" });
    expect(within(seen).getByText("Context signal: transition")).toBeTruthy();
    expect(seen.textContent).toContain(TAG_SENTENCE);
    expect(within(seen).getByText("Rising high-severity rate")).toBeTruthy();
    expect(seen.textContent).toContain(SEVERITY_SENTENCE);
  });

  it("shows a therapist review in 'Needs review' until the caregiver decides, and records the decision only (package 5)", () => {
    reviews.list = [
      {
        id: 41, childId: 5, openedBy: "therapist", status: "reviewed", interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", carePlanItemId: 9,
        finding: "suggested_change", note: "Try it before leaving the house.", reviewedAt: "2026-11-22T10:00:00.000Z",
        decision: null, decidedAt: null, createdAt: "2026-11-22T10:00:00.000Z",
      },
    ];
    render(<Overview />);
    const card = screen.getByRole("listitem", { name: "Therapist review: Show what's coming before a change" });
    expect(within(card).getByText(/Suggested change/)).toBeTruthy();
    expect(within(card).getByText("Try it before leaving the house.")).toBeTruthy();
    within(card).getByRole("button", { name: "Agree" }).click();
    expect(reviews.decide).toHaveBeenCalledWith({ id: 41, decision: "agree" }, expect.anything());
    expect(done.completeIdea).not.toHaveBeenCalled();
    expect(done.applyIdeas).not.toHaveBeenCalled();
    reviews.list = [];
  });
});
