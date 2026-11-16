/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import type { BehaviorRecommendations } from "@shared/behavior/recommendations";
import { attachPublishedEvidence } from "../behaviorPhase3";
import { MemoryEvidenceIndex, type EvidenceIndex, type MemoryChunk, type MemorySource } from "./evidenceIndex";

const recommendations: BehaviorRecommendations = {
  childId: 1,
  rulesetVersion: "test",
  computedAt: "2026-10-17T12:00:00.000Z",
  windowDays: 28,
  patterns: [],
  recommendations: [{
    interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
    rank: 1,
    effectivePriority: 100,
    title: "Prepare for transitions",
    caregiverAction: "Show the next step before the change.",
    href: "/dashboard",
    triggeredByPatterns: ["A_B_HIGH_CORRELATION"],
    trace: [],
  }],
  suppressed: [],
  trace: [],
  metricsDigest: { abcEventCount: 3, tabletEventCount: 0, patternCount: 1 },
  clinicianReviewRequired: true,
};

const sources: MemorySource[] = [{
  sourceId: "reviewed",
  title: "Reviewed source",
  url: "https://example.invalid/reviewed",
  permissionStatus: "granted",
  reviewDue: "2099-12-31",
}];

const chunks: MemoryChunk[] = [{
  evidenceId: "reviewed:transition:1",
  sourceId: "reviewed",
  section: "Transitions",
  passage: "A reviewed passage about preparing for transitions.",
  sourceUrl: null,
  publicationDate: null,
  limitations: null,
  tags: [{ kind: "intervention", value: "PRE_TRANSITION_VISUAL_SCHEDULE", status: "approved" }],
}];

describe("behavior recommendation evidence boundary", () => {
  it("attaches evidence without changing the BLM recommendation or its order", async () => {
    const result = await attachPublishedEvidence(recommendations, new MemoryEvidenceIndex(sources, chunks));
    const { evidence, ...decisionFields } = result;
    expect(decisionFields).toEqual(recommendations);
    expect(evidence?.byIntervention.PRE_TRANSITION_VISUAL_SCHEDULE.records[0]?.evidenceId)
      .toBe("reviewed:transition:1");
  });

  it("returns the original BLM response when evidence retrieval fails", async () => {
    const broken: EvidenceIndex = { search: () => Promise.reject(new Error("index unavailable")) };
    await expect(attachPublishedEvidence(recommendations, broken)).resolves.toEqual(recommendations);
  });
});
