/**
 * C-2 §3.1: each recommendation card shows its own feedback in plain words for a parent: status, the goal,
 * the next check-in, and, when stalled, a gentle "what's getting in the way" prompt. No internal codes.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { RankedIntervention } from "@shared/behavior/interventionRules";
import { RecommendationCard } from "./RecommendationCard";

const base: RankedIntervention = {
  interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
  rank: 1,
  effectivePriority: 54,
  title: "Use a visual schedule before transitions",
  caregiverAction: "Show the picture schedule a minute before each change.",
  href: "/dashboard/talk",
  triggeredByPatterns: ["A_B_HIGH_CORRELATION"],
  trace: [],
  eligible: true,
  requiresHumanReview: true,
};

function renderCard(rec: Partial<RankedIntervention>) {
  return render(
    <ul>
      <RecommendationCard
        rec={{ ...base, ...rec }}
        patternTitles={{ A_B_HIGH_CORRELATION: "Transitions often come before hard moments" }}
        onDone={vi.fn()}
        doneDisabled={false}
      />
    </ul>,
  );
}

describe("RecommendationCard (C-2)", () => {
  it("shows a new idea with its goal and why it is suggested, in plain words", () => {
    renderCard({ feedback: { status: "new", suggestedTarget: "Use the picture schedule at 4 of 5 transitions." } });
    expect(screen.getByText("New idea")).toBeInTheDocument();
    expect(screen.getByText("Use the picture schedule at 4 of 5 transitions.")).toBeInTheDocument();
    expect(screen.getByText(/Transitions often come before hard moments/)).toBeInTheDocument();
    expect(screen.queryByText(/A_B_HIGH_CORRELATION|PRE_TRANSITION|Priority \d/)).toBeNull();
  });

  it("shows when the next check-in is for an intervention in the plan", () => {
    renderCard({ feedback: { status: "in_plan", suggestedTarget: "Goal", nextReviewAt: "2026-10-23" } });
    expect(screen.getByText("In your plan")).toBeInTheDocument();
    expect(screen.getByText(/Next check-in/)).toHaveTextContent(/Oct 23/);
  });

  it("says it is going well and when it was last done", () => {
    renderCard({ feedback: { status: "practising", lastCompletedAt: "2026-10-14T10:00:00.000Z" } });
    expect(screen.getByText("Going well")).toBeInTheDocument();
    expect(screen.getByText(/Last done/)).toHaveTextContent(/Oct 14/);
  });

  it("when stalled, asks gently what is getting in the way and suggests a smaller step or the BCBA", () => {
    renderCard({ feedback: { status: "stalled", reviewPrompt: "barriers", suggestedTarget: "Goal", nextReviewAt: "2026-10-01" } });
    expect(screen.getByText("Not started yet")).toBeInTheDocument();
    expect(screen.getByText(/What's getting in the way\?/)).toBeInTheDocument();
    expect(screen.getByText(/smaller first step/)).toBeInTheDocument();
    expect(screen.getByText(/BCBA/)).toBeInTheDocument();
  });

  it("says when the safety check is holding an idea back, and offers no Done button for it", () => {
    renderCard({ eligible: false, feedback: { status: "new" } });
    expect(screen.getByText(/On hold right now/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /done/i })).toBeNull();
  });

  it("plan 2.1: outside production an unsigned rule is labelled a draft and stays usable", () => {
    renderCard({ eligible: true, reason: "unsigned_rule" });
    expect(screen.getByText(/Draft rule: not reviewed for families yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /done/i })).toBeInTheDocument();
  });

  it("plan 2.1: a signed rule carries no draft label", () => {
    renderCard({ eligible: true, reason: "approved" });
    expect(screen.queryByText(/Draft rule/)).toBeNull();
  });

  it("plan 2.1: a refused unsigned rule shows as on hold, not as a draft", () => {
    renderCard({ eligible: false, reason: "unsigned_rule" });
    expect(screen.getByText(/On hold right now/)).toBeInTheDocument();
    expect(screen.queryByText(/Draft rule/)).toBeNull();
  });

  it("works with no feedback (older server): just the idea and its actions", () => {
    renderCard({});
    expect(screen.getByText(base.title)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /done/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /do this/i })).toHaveAttribute("href", base.href);
  });
});
