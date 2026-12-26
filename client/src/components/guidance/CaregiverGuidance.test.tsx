// Consolidation package 4 (docs/behavior/CAREGIVER_GUIDANCE.md §1): one "This week" section with four parts in a fixed
// order; observations without advice or usage targets; plan items with "How did it go?"; review reasons; new ideas only.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { CaregiverGuidance } from "./CaregiverGuidance";
import { ObservedPart } from "./ObservedPart";
import { PlanPart, ReviewPart } from "./PlanParts";
import { NextPart } from "./NextPart";
import type { GuidancePlanItem, GuidanceReport } from "@/lib/caregiverGuidance";
import type { RankedIntervention } from "@shared/behavior/interventionRules";

vi.mock("wouter", () => ({ Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const planItem = (extra: Partial<GuidancePlanItem> = {}): GuidancePlanItem => ({
  id: 11,
  interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
  goalText: "Use a picture schedule before leaving the park",
  reviewDate: "2026-12-01T00:00:00.000Z",
  lastCompletedAt: null,
  latestReport: null,
  reviewReason: null,
  previousPlanSuggestion: null,
  ...extra,
});

describe("CaregiverGuidance", () => {
  it("is one section, 'This week', with the four parts in order", () => {
    render(<CaregiverGuidance observed={<p>o</p>} plan={<p>p</p>} review={<p>r</p>} next={<p>n</p>} />);
    const section = screen.getByRole("region", { name: "This week" });
    const parts = within(section).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(parts).toEqual(["What we've seen", "In your plan", "Needs review", "What to do next"]);
  });
});

describe("ObservedPart", () => {
  const journey = {
    feedback: {
      windowSummary: "Over the last 28 days: 4 sessions.",
      journeyStats: { independentCorrectRate: 0.5, promptRate: 0.25, sessionCount: 4, novelSettingCount: 1, novelPersonCount: 0, incorrectTrialCount: 2 },
      skillFeedback: [{ targetId: "t1", label: "Requests help", phase: "acquisition", displayStatus: "practising" }],
      nextStepRecommendations: [{ stepId: "s1", label: "Try a new setting", rationale: "Because" }],
    },
  };
  const assessment = {
    completedAt: "2026-11-01T00:00:00.000Z",
    supportLevel: 2,
    domainScores: { communication: 40, social: 70 },
    recommendedComplexity: 2,
    aiSummary: "Saved summary.",
  };

  it("describes progress and the assessment, and never shows journey next steps", () => {
    render(<ObservedPart journey={journey as never} assessment={assessment as never} />);
    expect(screen.getByText("Over the last 28 days: 4 sessions.")).toBeTruthy();
    expect(screen.getByText("Requests help")).toBeTruthy();
    expect(screen.getByText(/Moderate day-to-day support/)).toBeTruthy();
    expect(screen.queryByText(/Level 2|amount of help/)).toBeNull();
    expect(screen.getByText(/communication and requesting/)).toBeTruthy();
    expect(screen.getByText("Saved summary.")).toBeTruthy();
    expect(screen.queryByText("Try a new setting")).toBeNull();
  });

  it("sets no usage target and gives no weekly instruction", () => {
    const { container } = render(<ObservedPart journey={journey as never} assessment={assessment as never} />);
    expect(container.textContent).not.toMatch(/aim for|uses this week|this week, start/i);
  });

  it("offers the assessment when there is none", () => {
    render(<ObservedPart journey={undefined} assessment={null} />);
    expect(screen.getByRole("link", { name: "Run the skill assessment" }).getAttribute("href")).toBe("/assessment");
  });
});

describe("PlanPart", () => {
  it("shows each plan item with Done and the five approved reports", () => {
    const onDone = vi.fn();
    const onReport = vi.fn();
    render(<PlanPart items={[planItem()]} onDone={onDone} onReport={onReport} pending={false} />);
    expect(screen.getByText("Show what's coming before a change")).toBeTruthy();
    expect(screen.getByText(/Use a picture schedule before leaving the park/)).toBeTruthy();
    const group = screen.getByRole("group", { name: /How did it go/ });
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["Tried it", "Helped", "Didn't help", "Not a fit", "Needs support"]);
    fireEvent.click(within(group).getByRole("button", { name: "Helped" }));
    expect(onReport).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }), "helped");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    // Owner request 2026-12-08: Done asks first; only Yes records.
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("alertdialog", { name: "Are you sure?" })).getByRole("button", { name: "Yes" }));
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }));
  });

  it("shows the latest report and marks it pressed", () => {
    render(
      <PlanPart
        items={[planItem({ latestReport: { interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", carePlanItemId: 11, report: "helped", reportedAt: "2026-11-23T10:00:00.000Z" } })]}
        onDone={vi.fn()}
        onReport={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByText(/You said: Helped/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Helped" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Tried it" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("keeps the report buttons focusable while a request is pending, and ignores clicks then (review finding 5)", () => {
    const onReport = vi.fn();
    render(<PlanPart items={[planItem()]} onDone={vi.fn()} onReport={onReport} pending />);
    const helped = screen.getByRole("button", { name: "Helped" });
    expect(helped.hasAttribute("disabled")).toBe(false);
    expect(helped.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(helped);
    expect(onReport).not.toHaveBeenCalled();
  });

  it("pressing the report already chosen sends nothing again (review finding 6)", () => {
    const onReport = vi.fn();
    const latestReport = { interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", carePlanItemId: 11, report: "helped" as const, reportedAt: "2026-11-23T10:00:00.000Z" };
    render(<PlanPart items={[planItem({ latestReport })]} onDone={vi.fn()} onReport={onReport} pending={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Helped" }));
    expect(onReport).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Not a fit" }));
    expect(onReport).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }), "not_a_fit");
  });

  it("shows why the idea is suggested and its sources while it is still recommended (review finding 3)", () => {
    render(
      <PlanPart
        items={[planItem()]}
        onDone={vi.fn()}
        onReport={vi.fn()}
        pending={false}
        detailsFor={(id) => (id === "PRE_TRANSITION_VISUAL_SCHEDULE" ? { why: ["changes between activities are hard"] } : undefined)}
      />,
    );
    expect(screen.getByText(/Why we suggest this: changes between activities are hard/)).toBeTruthy();
    expect(screen.getByText(/Suggested by AuXel's rules/)).toBeTruthy();
  });

  it("a goal the caregiver wrote has no report choices and no Done", () => {
    render(<PlanPart items={[planItem({ interventionId: null, goalText: "Brush teeth together" })]} onDone={vi.fn()} onReport={vi.fn()} pending={false} />);
    expect(screen.getByText("Brush teeth together")).toBeTruthy();
    expect(screen.queryByRole("group", { name: /How did it go/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
  });

  it("says when the plan is empty", () => {
    render(<PlanPart items={[]} onDone={vi.fn()} onReport={vi.fn()} pending={false} />);
    expect(screen.getByText(/Nothing in your plan yet/)).toBeTruthy();
  });
});

describe("ReviewPart", () => {
  it("asks what is in the way for a stalled item and repeats a review report", () => {
    render(
      <ReviewPart
        items={[
          planItem({ id: 1, reviewReason: "stalled" }),
          planItem({ id: 2, interventionId: "ENABLE_REGULATION_MODE", reviewReason: "reported", latestReport: { interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: 2, report: "not_a_fit", reportedAt: "2026-11-23T10:00:00.000Z" } }),
        ]}
        complexity={null}
        onDone={vi.fn()}
        onReport={vi.fn()}
        pending={false}
      />,
    );
    expect(screen.getByText("What's getting in the way?")).toBeTruthy();
    expect(screen.getByText(/You said: Not a fit/)).toBeTruthy();
  });

  it("names both settings when the assessment and the tablet differ, with a link to Configuration", () => {
    render(<ReviewPart items={[]} complexity={{ recommended: 3, applied: 2 }} onDone={vi.fn()} onReport={vi.fn()} pending={false} />);
    expect(screen.getByText(/recommends tablet complexity 3/)).toBeTruthy();
    expect(screen.getByText(/set to 2/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Review in Configuration/ }).getAttribute("href")).toBe("/dashboard/config");
  });

  it("says when nothing needs review", () => {
    render(<ReviewPart items={[]} complexity={null} onDone={vi.fn()} onReport={vi.fn()} pending={false} />);
    expect(screen.getByText("Nothing needs review right now.")).toBeTruthy();
  });

  it("offers 'Ask your therapist' on an item, or says it is waiting when a request is open (package 5)", () => {
    const onAsk = vi.fn();
    const channel = (open: boolean) => ({
      awaiting: [],
      onDecide: vi.fn(),
      requestFor: () => (open ? ({ id: 1 } as never) : undefined),
      onAsk,
      pending: false,
    });
    const { unmount } = render(
      <ReviewPart items={[planItem({ reviewReason: "stalled" })]} complexity={null} channel={channel(false)} onDone={vi.fn()} onReport={vi.fn()} pending={false} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Ask your therapist" }));
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }));
    unmount();
    render(<ReviewPart items={[planItem({ reviewReason: "stalled" })]} complexity={null} channel={channel(true)} onDone={vi.fn()} onReport={vi.fn()} pending={false} />);
    expect(screen.getByText("Waiting for your therapist.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask your therapist" })).toBeNull();
  });
});

// D1 (docs/backlog/D1-previous-plan-report-suggestions.md): a report from a replaced plan is a suggestion that says it
// came from a previous plan and names that plan. It is never shown as "You said" for the new item.
describe("a report from a previous plan (D1)", () => {
  // Noon on that local date: the copy shows the caregiver's local date, so the fixture must not cross midnight in any
  // time zone (a UTC instant would read as the day before in UTC-11).
  const localNoon = (month: number, day: number) => new Date(2026, month - 1, day, 12).toISOString();
  const fromOldPlan = (over: Partial<NonNullable<GuidanceReport["previousPlan"]>> = {}): GuidanceReport => ({
    interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
    carePlanItemId: null,
    report: "helped",
    reportedAt: localNoon(12, 7),
    previousPlan: {
      planItemId: 7,
      itemGoal: "Use a visual timer",
      replacedAt: localNoon(12, 14),
      goals: ["Use a visual timer", "Offer two choices"],
      ...over,
    },
  });
  const actions = { onDone: vi.fn(), onReport: vi.fn(), pending: false };

  it("shows on the plan item as a suggestion from a previous plan, naming the plan, and not as 'You said'", () => {
    render(<PlanPart items={[planItem({ previousPlanSuggestion: fromOldPlan() })]} {...actions} />);
    const note = screen.getByRole("note", { name: "From a previous plan" });
    expect(within(note).getByText("You said: Helped (Mon, Dec 7)")).toBeTruthy();
    expect(within(note).getByText("That plan was replaced on Mon, Dec 14. It had: Use a visual timer; Offer two choices.")).toBeTruthy();
    expect(screen.queryByText(/^You said: Helped,/)).toBeNull();
    expect(screen.getByRole("button", { name: "Helped" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("leaves out the plan line when the replace record is gone", () => {
    render(<PlanPart items={[planItem({ previousPlanSuggestion: fromOldPlan({ replacedAt: null, goals: [], itemGoal: null }) })]} {...actions} />);
    const note = screen.getByRole("note", { name: "From a previous plan" });
    expect(within(note).queryByText(/That plan was replaced/)).toBeNull();
  });

  it("shows nothing extra on a plan item without one", () => {
    render(<PlanPart items={[planItem()]} {...actions} />);
    expect(screen.queryByRole("note", { name: "From a previous plan" })).toBeNull();
  });

  it("shows on the idea's card in 'What to do next' when the idea is not in the plan", () => {
    const idea: RankedIntervention = {
      interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
      rank: 1,
      effectivePriority: 54,
      title: "Use a visual schedule before transitions",
      caregiverAction: "Show the picture schedule a minute before each change.",
      href: "/dashboard/talk",
      triggeredByPatterns: [],
      trace: [],
      eligible: true,
      requiresHumanReview: true,
    };
    render(
      <NextPart
        ideas={[idea]}
        evidenceFor={() => undefined}
        previousPlanFor={(id) => (id === idea.interventionId ? fromOldPlan() : null)}
        ideasDone={null}
        state={{ kind: "available" }}
        resting={[]}
        onRetry={vi.fn()}
        onApply={vi.fn()}
        applyDisabled={false}
        applyPending={false}
        onDone={vi.fn()}
        doneDisabled={false}
      />,
    );
    const card = screen.getByRole("listitem", { name: /Use a visual schedule before transitions/ });
    const note = within(card).getByRole("note", { name: "From a previous plan" });
    expect(within(note).getByText("You said: Helped (Mon, Dec 7)")).toBeTruthy();
  });
});
