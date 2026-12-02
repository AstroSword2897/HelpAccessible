/** @vitest-environment node */
// Owner review of #278 (Gate 4, professional review): who may approve a claim, and what a re-proposal does.
import { describe, expect, it } from "vitest";
import { claimApprovalProblem, claimDecisionProblem, reproposalEffect, type ClaimContent } from "./ingest";

const approvedInterventionTag = { kind: "intervention", value: "PRE_TRANSITION_VISUAL_SCHEDULE", status: "approved" };
const claim = { proposedBy: "Om Patel", interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", communicationMethods: [] as string[] };

describe("claimApprovalProblem", () => {
  it("allows a different qualified reviewer when the passage has an approved intervention tag", () => {
    expect(claimApprovalProblem({ claim, tags: [approvedInterventionTag], reviewer: "Dr. Reviewer", reviewerRole: "behavior_clinical" })).toBeNull();
  });

  it("refuses self-approval, whatever the spacing or case", () => {
    const problem = claimApprovalProblem({ claim, tags: [approvedInterventionTag], reviewer: "  om patel ", reviewerRole: "multidisciplinary" });
    expect(problem).toMatch(/proposed it/i);
  });

  it("refuses when the passage has only a pattern tag", () => {
    const tags = [{ kind: "pattern", value: "A_B_HIGH_CORRELATION", status: "approved" }];
    expect(claimApprovalProblem({ claim, tags, reviewer: "Dr. Reviewer", reviewerRole: "behavior_clinical" })).toMatch(/intervention tag/i);
  });

  it("refuses when the intervention tag is only proposed, or is for another intervention", () => {
    const proposed = [{ ...approvedInterventionTag, status: "proposed" }];
    const other = [{ ...approvedInterventionTag, value: "PREPARE_QUIET_SPACE" }];
    expect(claimApprovalProblem({ claim, tags: proposed, reviewer: "Dr. Reviewer", reviewerRole: "behavior_clinical" })).toMatch(/intervention tag/i);
    expect(claimApprovalProblem({ claim, tags: other, reviewer: "Dr. Reviewer", reviewerRole: "behavior_clinical" })).toMatch(/intervention tag/i);
  });

  it("keeps the communication-methods reviewer rule", () => {
    const aac = { ...claim, communicationMethods: ["AAC"] };
    expect(claimApprovalProblem({ claim: aac, tags: [approvedInterventionTag], reviewer: "Dr. Reviewer", reviewerRole: "behavior_clinical" })).toMatch(/slp_aac/);
    expect(claimApprovalProblem({ claim: aac, tags: [approvedInterventionTag], reviewer: "SLP", reviewerRole: "slp_aac" })).toBeNull();
  });
});

const content: ClaimContent = {
  claimText: "Visual schedules may help some children prepare for transitions.",
  ageGroups: ["6-12"],
  communicationMethods: [],
  limitations: "Small studies.",
  safetyConsiderations: [],
  contextualInformation: null,
};

describe("reproposalEffect", () => {
  it("inserts a new claim", () => {
    expect(reproposalEffect(undefined, content)).toEqual({ action: "insert" });
  });

  it("leaves an approved review in place when the content is identical (order of list items does not matter)", () => {
    const existing = { id: 7, status: "approved" as const, reviewedBy: "Dr. Reviewer", reviewedOn: "2026-11-20", content: { ...content, ageGroups: ["6-12"] } };
    expect(reproposalEffect(existing, { ...content })).toEqual({ action: "unchanged" });
  });

  it("resets a reviewed claim whose content changed, and says whose review it clears", () => {
    const existing = { id: 7, status: "approved" as const, reviewedBy: "Dr. Reviewer", reviewedOn: "2026-11-20", content };
    const effect = reproposalEffect(existing, { ...content, claimText: "Changed wording." });
    expect(effect.action).toBe("reset");
    expect(effect.action === "reset" && effect.warning).toMatch(/clears the approved review by Dr\. Reviewer on 2026-11-20/);
  });

  it("updates a still-proposed claim without a warning", () => {
    const existing = { id: 7, status: "proposed" as const, reviewedBy: null, reviewedOn: null, content };
    expect(reproposalEffect(existing, { ...content, limitations: "Different." })).toEqual({ action: "reset", warning: null });
  });
});

// Review of #278 split (MEDIUM): a decided claim is never silently re-decided; it must be re-proposed first.
describe("claimDecisionProblem", () => {
  it("allows a decision only while the claim is proposed", () => {
    expect(claimDecisionProblem({ id: 3, status: "proposed", reviewedBy: null })).toBeNull();
  });

  it("refuses to re-decide an approved or rejected claim, naming who decided it", () => {
    expect(claimDecisionProblem({ id: 3, status: "approved", reviewedBy: "Dr. Reviewer" })).toMatch(/already approved by Dr\. Reviewer.*re-propose/i);
    expect(claimDecisionProblem({ id: 3, status: "rejected", reviewedBy: "SLP" })).toMatch(/already rejected by SLP/i);
  });
});
