/** @vitest-environment node */
// Package 3 (P0-7, owner decision 2026-11-22): GET /api/behavior/journey returns the caregiver view of the journey:
// no next steps, function hypotheses or inferences reach caregivers or linked therapists.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests } from "../storage";
import { seedFamily, withBehaviorApp } from "./behaviorTestHarness";

vi.mock("../journeyEngine", () => ({
  assessLearnerJourney: vi.fn(async () => ({
    analysis: { inferences: [{ ruleId: "R5", priority: 1, summary: "Possible reinforcer satiation" }] },
    skillStateMap: {},
    gates: [],
    learnerProfile: null,
    feedback: {
      childId: 1,
      windowSummary: "Summary.",
      skillFeedback: [{ targetId: 7, label: "Request help", phase: "acquisition", progressSummary: "3 of 5", promptingNote: null, nextStep: { stepId: "s1", label: "Introduce a gesture prompt" }, gatesBlocking: [] }],
      behaviorFeedback: [{ patternId: "A_B_HIGH_CORRELATION", functionHypothesis: "escape", confirmed: false, replacementTarget: "Ask for a break", reinforcerSuggestion: "sensory:swing", plainSummary: "x" }],
      nextStepRecommendations: [{ stepId: "s1", label: "Introduce a gesture prompt" }],
      journeyMilestones: [],
    },
  })),
}));

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetStorageForTests());

describe("GET /api/behavior/journey (caregiver view)", () => {
  it("returns skill progress without next steps, function hypotheses or inferences", async () => {
    const family = await seedFamily("journey");
    await withBehaviorApp(family.caregiver, async (request) => {
      const res = await request("GET", `/api/behavior/journey?childId=${family.childId}`);
      expect(res.status).toBe(200);
      const body = res.json as { analysis: { inferences: unknown[] }; feedback: Record<string, unknown> & { skillFeedback: Array<{ nextStep: unknown; progressSummary: string }> } };
      expect(body.feedback.nextStepRecommendations).toEqual([]);
      expect(body.feedback.behaviorFeedback).toEqual([]);
      expect(body.feedback.skillFeedback[0]).toMatchObject({ progressSummary: "3 of 5", nextStep: null });
      expect(body.analysis.inferences).toEqual([]);
    });
  });
});
