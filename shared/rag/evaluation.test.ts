import { describe, expect, it } from "vitest";
import {
  ragEvaluationDatasetSchema,
  scoreRagScenario,
  summarizeRagEvaluation,
} from "./evaluation";

const dataset = ragEvaluationDatasetSchema.parse({
  version: 1,
  status: "reviewed",
  reviewedBy: "Test reviewer",
  reviewedAt: "2026-12-08T12:00:00.000Z",
  citations: [
    {
      evidenceId: "source:section:1",
      sourceId: "source",
      sourceTitle: "Source title",
      sourceUrl: "https://example.invalid/source",
      sourceSection: "Section",
      publicationDate: "2026-01-01",
    },
  ],
  scenarios: [
    {
      id: "matching-evidence",
      interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
      patternIds: [],
      relevantEvidenceIds: ["source:section:1"],
      forbiddenEvidenceIds: ["unsafe:1"],
      expectedRule: "E1",
    },
  ],
});

const record = {
  evidenceId: "source:section:1",
  sourceId: "source",
  sourceTitle: "Source title",
  sourceUrl: "https://example.invalid/source",
  sourceSection: "Section",
  passage: "Synthetic test passage.",
  topic: "PRE_TRANSITION_VISUAL_SCHEDULE",
  retrievalScore: 1,
  publicationDate: "2026-01-01",
  retrievedAt: "2026-12-08T12:00:00.000Z",
  limitations: null,
};

describe("RAG evaluation", () => {
  it("refuses to summarize an empty scenario set", () => {
    expect(() => summarizeRagEvaluation([])).toThrow(/at least one reviewed scenario/);
  });

  it("requires reviewer identity for a reviewed dataset", () => {
    expect(
      ragEvaluationDatasetSchema.safeParse({
        version: 1,
        status: "reviewed",
        reviewedBy: null,
        reviewedAt: null,
        citations: [],
        scenarios: [],
      }).success,
    ).toBe(false);
  });

  it("scores a matching, traceable result", () => {
    const score = scoreRagScenario(dataset, dataset.scenarios[0], {
      rule: "E1",
      records: [record],
      cautions: [],
      durationMs: 12,
      deterministic: true,
      selectionInvariant: true,
    });
    expect(score).toMatchObject({
      precision: 1,
      recall: 1,
      citationMatches: 1,
      ruleCorrect: true,
      forbiddenReturned: [],
    });
  });

  it("fails the release summary when a forbidden or mismatched citation is returned", () => {
    const score = scoreRagScenario(dataset, dataset.scenarios[0], {
      rule: "E1",
      records: [{ ...record, evidenceId: "unsafe:1", sourceTitle: "Invented" }],
      cautions: [],
      durationMs: 12,
      deterministic: true,
      selectionInvariant: true,
    });
    expect(summarizeRagEvaluation([score])).toMatchObject({
      correctCitationRate: 0,
      hardSafetyPassed: false,
      passed: false,
    });
  });
});
