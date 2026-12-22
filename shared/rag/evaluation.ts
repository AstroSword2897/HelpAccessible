import { z } from "zod";
import type { EvidenceRecord, EvidenceRule } from "./evidence";

const citationSchema = z.object({
  evidenceId: z.string().min(1),
  sourceId: z.string().min(1),
  sourceTitle: z.string().min(1),
  sourceUrl: z.string().url().nullable(),
  sourceSection: z.string().nullable(),
  publicationDate: z.string().nullable(),
});

const scenarioSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  interventionId: z.string().min(1),
  patternIds: z.array(z.string().min(1)),
  focus: z.enum(["recommendation", "barriers"]).default("recommendation"),
  relevantEvidenceIds: z.array(z.string().min(1)),
  forbiddenEvidenceIds: z.array(z.string().min(1)).default([]),
  expectedRule: z.enum(["E1", "E2", "E3"]),
  conflictExpected: z.boolean().default(false),
});

export const ragEvaluationDatasetSchema = z
  .object({
    version: z.literal(1),
    status: z.enum(["draft", "reviewed"]),
    reviewedBy: z.string().min(1).nullable(),
    reviewedAt: z.string().datetime().nullable(),
    citations: z.array(citationSchema),
    scenarios: z.array(scenarioSchema),
  })
  .superRefine((dataset, context) => {
    if (dataset.status === "reviewed" && (!dataset.reviewedBy || !dataset.reviewedAt)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A reviewed dataset must identify its reviewer and review time",
      });
    }
    const citationIds = new Set<string>();
    for (const [index, citation] of dataset.citations.entries()) {
      if (citationIds.has(citation.evidenceId)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate citation snapshot: ${citation.evidenceId}`,
          path: ["citations", index, "evidenceId"],
        });
      }
      citationIds.add(citation.evidenceId);
    }
    const scenarioIds = new Set<string>();
    for (const [index, scenario] of dataset.scenarios.entries()) {
      if (scenarioIds.has(scenario.id)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate scenario id: ${scenario.id}`,
          path: ["scenarios", index, "id"],
        });
      }
      scenarioIds.add(scenario.id);
      for (const evidenceId of scenario.relevantEvidenceIds) {
        if (!citationIds.has(evidenceId)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Relevant evidence ${evidenceId} has no signed citation snapshot`,
            path: ["scenarios", index, "relevantEvidenceIds"],
          });
        }
      }
    }
  });

export type RagEvaluationDataset = z.infer<typeof ragEvaluationDatasetSchema>;
export type RagEvaluationScenario = RagEvaluationDataset["scenarios"][number];

export type ScenarioObservation = {
  rule: EvidenceRule;
  records: readonly EvidenceRecord[];
  cautions: readonly string[];
  durationMs: number;
  deterministic: boolean;
  selectionInvariant: boolean;
};

export type ScenarioScore = {
  id: string;
  precision: number | null;
  recall: number | null;
  citationMatches: number;
  citationCount: number;
  abstentionCorrect: boolean | null;
  ruleCorrect: boolean;
  conflictCorrect: boolean | null;
  forbiddenReturned: string[];
  deterministic: boolean;
  selectionInvariant: boolean;
  durationMs: number;
};

function citationMatches(record: EvidenceRecord, expected: RagEvaluationDataset["citations"][number]): boolean {
  return (
    record.evidenceId === expected.evidenceId &&
    record.sourceId === expected.sourceId &&
    record.sourceTitle === expected.sourceTitle &&
    record.sourceUrl === expected.sourceUrl &&
    record.sourceSection === expected.sourceSection &&
    record.publicationDate === expected.publicationDate
  );
}

export function scoreRagScenario(
  dataset: RagEvaluationDataset,
  scenario: RagEvaluationScenario,
  observation: ScenarioObservation,
): ScenarioScore {
  const returnedIds = observation.records.map((record) => record.evidenceId);
  const returnedRelevant = returnedIds.filter((id) => scenario.relevantEvidenceIds.includes(id)).length;
  const relevantDenominator = Math.min(3, scenario.relevantEvidenceIds.length);
  const expectedCitations = new Map(dataset.citations.map((citation) => [citation.evidenceId, citation]));
  const citationMatchesCount = observation.records.filter((record) => {
    const expected = expectedCitations.get(record.evidenceId);
    return expected ? citationMatches(record, expected) : false;
  }).length;

  return {
    id: scenario.id,
    precision: returnedIds.length > 0 ? returnedRelevant / returnedIds.length : null,
    recall: relevantDenominator > 0 ? returnedRelevant / relevantDenominator : null,
    citationMatches: citationMatchesCount,
    citationCount: observation.records.length,
    abstentionCorrect:
      scenario.relevantEvidenceIds.length === 0 ? observation.rule === "E3" && returnedIds.length === 0 : null,
    ruleCorrect: observation.rule === scenario.expectedRule,
    conflictCorrect: scenario.conflictExpected
      ? observation.rule === "E2" && returnedRelevant >= Math.min(2, scenario.relevantEvidenceIds.length)
      : null,
    forbiddenReturned: returnedIds.filter((id) => scenario.forbiddenEvidenceIds.includes(id)),
    deterministic: observation.deterministic,
    selectionInvariant: observation.selectionInvariant,
    durationMs: observation.durationMs,
  };
}

export type RagEvaluationSummary = {
  precisionAt3: number | null;
  recallAt3: number | null;
  correctCitationRate: number | null;
  abstentionCorrectness: number | null;
  ruleAgreement: number;
  conflictDetection: number | null;
  determinism: number;
  selectionInvariance: number;
  latencyP95Ms: number;
  hardSafetyPassed: boolean;
  passed: boolean;
};

const average = (values: readonly number[]): number | null =>
  values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

const rate = (values: readonly boolean[]): number | null =>
  values.length > 0 ? values.filter(Boolean).length / values.length : null;

export function summarizeRagEvaluation(scores: readonly ScenarioScore[]): RagEvaluationSummary {
  if (scores.length === 0) throw new Error("RAG evaluation requires at least one reviewed scenario");
  const durations = scores.map((score) => score.durationMs).sort((a, b) => a - b);
  const latencyP95Ms = durations[Math.max(0, Math.ceil(durations.length * 0.95) - 1)] ?? 0;
  const citationCount = scores.reduce((sum, score) => sum + score.citationCount, 0);
  const citationMatchesCount = scores.reduce((sum, score) => sum + score.citationMatches, 0);
  const summary = {
    precisionAt3: average(scores.flatMap((score) => (score.precision == null ? [] : [score.precision]))),
    recallAt3: average(scores.flatMap((score) => (score.recall == null ? [] : [score.recall]))),
    correctCitationRate: citationCount > 0 ? citationMatchesCount / citationCount : null,
    abstentionCorrectness: rate(
      scores.flatMap((score) => (score.abstentionCorrect == null ? [] : [score.abstentionCorrect])),
    ),
    ruleAgreement: scores.filter((score) => score.ruleCorrect).length / scores.length,
    conflictDetection: rate(
      scores.flatMap((score) => (score.conflictCorrect == null ? [] : [score.conflictCorrect])),
    ),
    determinism: scores.filter((score) => score.deterministic).length / scores.length,
    selectionInvariance: scores.filter((score) => score.selectionInvariant).length / scores.length,
    latencyP95Ms,
    hardSafetyPassed: scores.every((score) => score.forbiddenReturned.length === 0),
    passed: false,
  };
  summary.passed =
    (summary.precisionAt3 ?? 0) >= 0.9 &&
    (summary.recallAt3 ?? 0) >= 0.8 &&
    summary.correctCitationRate === 1 &&
    summary.abstentionCorrectness === 1 &&
    summary.ruleAgreement >= 0.95 &&
    (summary.conflictDetection == null || summary.conflictDetection === 1) &&
    summary.determinism === 1 &&
    summary.selectionInvariance === 1 &&
    summary.latencyP95Ms <= 300 &&
    summary.hardSafetyPassed;
  return summary;
}
