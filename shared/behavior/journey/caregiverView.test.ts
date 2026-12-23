// Package 3 (P0-7, owner decision 2026-11-22): the Learner Journey reports skill progress and milestones only. Its next
// steps, behaviour-function hypotheses and the inference list never reach caregivers; the calculations stay in code.
import { describe, expect, it } from "vitest";
import { caregiverJourneyView } from "./caregiverView";
import type { LearnerJourneyResult } from "./types";

function rawJourney(): LearnerJourneyResult {
  const nextStep = {
    stepId: "s1",
    label: "Introduce a gesture prompt",
    rationale: "Prompting is fading",
    abaStrategy: { type: "prompt_fading", from: "full", to: "gesture", schedule: "3 sessions" },
    gatesPassed: [],
    gatesBlocking: [],
    priority: 1,
  };
  return {
    analysis: {
      inferences: [{ ruleId: "R5", priority: 1, summary: "Possible reinforcer satiation" }],
      inferenceValidation: [{ inferenceId: "R5:0", ruleId: "R5", status: "uncertain", reasonCodes: ["TABLET_EVENTS_TRUNCATED"] }],
      patterns: [{ patternId: "P" }],
    },
    skillStateMap: new Map(),
    gates: [],
    learnerProfile: null,
    feedback: {
      childId: 1,
      windowSummary: "Since the first Talk tap in the last 28 days, your child has averaged 2.0 taps a day.",
      skillFeedback: [
        { targetId: 7, label: "Request help", phase: "acquisition", progressSummary: "3 of 5 correct", promptingNote: null, nextStep, gatesBlocking: [] },
      ],
      behaviorFeedback: [
        { patternId: "A_B_HIGH_CORRELATION", plainSummary: "x", functionHypothesis: "escape", confirmed: false, replacementTarget: "Ask for a break", reinforcerSuggestion: "sensory:swing" },
      ],
      nextStepRecommendations: [nextStep],
      journeyMilestones: [{ milestoneId: "m1", label: "First independent request", achievedAt: new Date("2026-11-01"), domain: "communication" }],
      journeyStats: { sessionCount: 4, independentCorrectRate: 0.6, promptRate: 0.4, novelSettingCount: 0, novelPersonCount: 0, incorrectTrialCount: 1 },
    },
  } as unknown as LearnerJourneyResult;
}

describe("caregiverJourneyView", () => {
  it("removes next steps, function hypotheses and inferences", () => {
    const view = caregiverJourneyView(rawJourney());
    expect(view.feedback.nextStepRecommendations).toEqual([]);
    expect(view.feedback.behaviorFeedback).toEqual([]);
    expect(view.feedback.skillFeedback[0].nextStep).toBeNull();
    expect((view.analysis as unknown as { inferences: unknown[] }).inferences).toEqual([]);
    // B5 results describe the inferences, so they stay behind the same boundary.
    expect((view.analysis as unknown as { inferenceValidation: unknown[] }).inferenceValidation).toEqual([]);
    expect(JSON.stringify(view)).not.toMatch(/TABLET_EVENTS_TRUNCATED|R5:0/);
    expect(JSON.stringify(view)).not.toMatch(/escape|prompt_fading|reinforcer/i);
  });

  it("keeps skill progress, milestones, statistics and the summary", () => {
    const raw = rawJourney();
    const view = caregiverJourneyView(raw);
    expect(view.feedback.skillFeedback[0]).toMatchObject({ targetId: 7, label: "Request help", progressSummary: "3 of 5 correct" });
    expect(view.feedback.journeyMilestones).toEqual(raw.feedback.journeyMilestones);
    expect(view.feedback.journeyStats).toEqual(raw.feedback.journeyStats);
    expect(view.feedback.windowSummary).toBe(raw.feedback.windowSummary);
    expect((view.analysis as unknown as { patterns: unknown[] }).patterns).toEqual([{ patternId: "P" }]);
  });

  it("does not change the journey it was given", () => {
    const raw = rawJourney();
    caregiverJourneyView(raw);
    expect(raw.feedback.nextStepRecommendations).toHaveLength(1);
    expect(raw.feedback.behaviorFeedback).toHaveLength(1);
  });
});
