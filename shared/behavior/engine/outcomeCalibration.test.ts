import { describe, expect, it } from "vitest";
import { detectPossibleAdverse, interventionFeedback, OutcomeCalibration } from "./outcomeCalibration";

const NOW = new Date("2026-05-28T12:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000).toISOString();

const plan = (addedDaysAgo: number, reviewInDays: number) => ({
  appliedAt: daysAgo(addedDaysAgo),
  reviewDate: daysAgo(-reviewInDays),
  goalText: "Use the picture schedule at 4 of 5 transitions.",
});

describe("interventionFeedback (C-2 §3.1)", () => {
  it("new: not in the care plan; the template goal is the suggested target", () => {
    expect(interventionFeedback({ templateGoal: "Template goal", now: NOW })).toEqual({
      feedback: { status: "new", lastCompletedAt: undefined, suggestedTarget: "Template goal", nextReviewAt: undefined },
      priorityAdjustment: 0,
    });
  });

  it("in_plan: in the plan before its review date; target and next check come from the plan item", () => {
    const p = plan(5, 25);
    expect(interventionFeedback({ carePlan: p, templateGoal: "Template goal", now: NOW })).toEqual({
      feedback: { status: "in_plan", lastCompletedAt: undefined, suggestedTarget: p.goalText, nextReviewAt: p.reviewDate.slice(0, 10) },
      priorityAdjustment: 0,
    });
  });

  it("in_plan: past its review date but tried since it was added is not stalled", () => {
    const r = interventionFeedback({ carePlan: plan(40, -10), lastCompletedAt: daysAgo(20), now: NOW });
    expect(r.feedback.status).toBe("in_plan");
    expect(r.priorityAdjustment).toBe(0);
  });

  // ADR-019 / Package 2: the care plan is checked first. A completion records an attempt; outside the plan it is new.
  it("a recent completion of an idea not in the care plan is new, never practising", () => {
    const r = interventionFeedback({ lastCompletedAt: daysAgo(2), now: NOW });
    expect(r.feedback.status).toBe("new");
    expect(r.feedback.lastCompletedAt).toBe(daysAgo(2));
    expect(r.priorityAdjustment).toBe(0);
  });

  it("practising: completed within 7 days keeps its place and reports when", () => {
    const r = interventionFeedback({ carePlan: plan(40, -10), lastCompletedAt: daysAgo(7), now: NOW });
    expect(r).toMatchObject({ feedback: { status: "practising", lastCompletedAt: daysAgo(7) }, priorityAdjustment: 0 });
  });

  it("stalled: review date passed with no completion since it was added steps back and asks about barriers", () => {
    const r = interventionFeedback({ carePlan: plan(40, -10), lastCompletedAt: daysAgo(60), now: NOW });
    expect(r).toMatchObject({
      feedback: { status: "stalled", reviewPrompt: "barriers" },
      priorityAdjustment: OutcomeCalibration.stalledStepBack,
    });
    expect(OutcomeCalibration.stalledStepBack).toBeGreaterThan(0);
  });

  it("ignores an unparseable or future completion time", () => {
    expect(interventionFeedback({ lastCompletedAt: "not a date", now: NOW }).feedback.status).toBe("new");
    expect(interventionFeedback({ carePlan: plan(5, 25), lastCompletedAt: daysAgo(-1), now: NOW }).feedback).toMatchObject({
      status: "in_plan",
      lastCompletedAt: undefined,
    });
  });
});

describe("detectPossibleAdverse", () => {
  it("returns true when Δhigh ≥ 2 and hadRecentCompletion", () => {
    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 1,
        currentHighCount: 3,
        hadRecentCompletion: true,
      }),
    ).toBe(true);

    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 0,
        currentHighCount: OutcomeCalibration.adverseHighCountDelta,
        hadRecentCompletion: true,
      }),
    ).toBe(true);
  });

  it("returns false when there was no recent completion", () => {
    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 1,
        currentHighCount: 10,
        hadRecentCompletion: false,
      }),
    ).toBe(false);

    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 1,
        currentHighCount: 10,
      }),
    ).toBe(false);
  });

  it("returns false when prior or current high count is undefined", () => {
    expect(
      detectPossibleAdverse({
        currentHighCount: 5,
        hadRecentCompletion: true,
      }),
    ).toBe(false);

    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 1,
        hadRecentCompletion: true,
      }),
    ).toBe(false);
  });

  it("returns false when high-count delta is insufficient", () => {
    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 2,
        currentHighCount: 3,
        hadRecentCompletion: true,
      }),
    ).toBe(false);

    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 5,
        currentHighCount: 4,
        hadRecentCompletion: true,
      }),
    ).toBe(false);
  });
});
