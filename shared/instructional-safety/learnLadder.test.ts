import { describe, expect, it } from "vitest";
import { DEFAULT_INSTRUCTIONAL_SUPPORT } from "./instructionalSupport";
import {
  ladderSkipScoresAsFailure,
  latencyActionIfSlower,
  latencySupportCandidate,
  nextLearnLadderStep,
} from "./learnLadder";
import { displayStatusFromPhase, proposeTransition } from "./masteryPolicy";

describe("learn ladder", () => {
  it("skips worked examples when disallowed and jumps to learner_choice at max prompts", () => {
    expect(
      nextLearnLadderStep("offer_hint", { ...DEFAULT_INSTRUCTIONAL_SUPPORT, workedExamplesAllowed: false }, 0),
    ).toBe("independent_retry");
    expect(nextLearnLadderStep("wait", DEFAULT_INSTRUCTIONAL_SUPPORT, 2)).toBe("learner_choice");
  });

  it("latency candidate is not ML", () => {
    const candidate = latencySupportCandidate("extend_wait_time", { trialMs: 9000, medianMs: 4000 });
    expect(candidate.source).toBe("instructional_ladder");
    expect(candidate.payload).toMatchObject({ action: "extend_wait_time" });
  });

  it("skip never scores the current item as a failure", () => {
    expect(ladderSkipScoresAsFailure()).toBe(false);
  });

  it("emits a latency support candidate only when slower than the documented median ratio", () => {
    expect(latencyActionIfSlower(4000, 4000)).toBeNull();
    expect(latencyActionIfSlower(9000, 4000)).toBe("extend_wait_time");
  });
});

describe("mastery policy", () => {
  it("proposeTransition never writes skill targets", () => {
    const proposal = proposeTransition({ currentPhase: "fluency", proposedPhase: "mastery" });
    expect(proposal.writesSkillTarget).toBe(false);
    expect(proposal.requiresHumanReview).toBe(true);
  });

  it("maps generalization to demonstrated until a review row is approved", () => {
    expect(
      displayStatusFromPhase("generalization", { generalizationTrialCount: 2, generalizationApproved: false }),
    ).toBe("demonstrated_in_this_context");
    expect(
      displayStatusFromPhase("generalization", { generalizationTrialCount: 2, generalizationApproved: true }),
    ).toBe("generalized");
  });
});
