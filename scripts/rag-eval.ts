#!/usr/bin/env tsx
import { readFile, writeFile } from "node:fs/promises";
import { parse } from "yaml";
import { annotate } from "@shared/rag/annotate";
import {
  ragEvaluationDatasetSchema,
  scoreRagScenario,
  summarizeRagEvaluation,
  type ScenarioScore,
} from "@shared/rag/evaluation";
import { defaultEvidenceIndex } from "../server/rag/evidenceIndex";
import { retrieveEvidence } from "../server/rag/retrieve";

type CliOptions = { datasetPath: string; reportPath: string };

function optionsFromArgs(args: readonly string[]): CliOptions {
  const valueAfter = (flag: string): string | undefined => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const date = new Date().toISOString().slice(0, 10);
  return {
    datasetPath: valueAfter("--dataset") ?? "docs/rag/eval/scenarios.yaml",
    reportPath: valueAfter("--report") ?? `docs/rag/eval/report-${date}.md`,
  };
}

const percent = (value: number | null): string =>
  value == null ? "not measured" : `${(value * 100).toFixed(1)}%`;

function reportMarkdown(
  datasetPath: string,
  scores: readonly ScenarioScore[],
  summary: ReturnType<typeof summarizeRagEvaluation>,
): string {
  const status = summary.passed ? "PASS" : "FAIL";
  const rows = scores
    .map(
      (score) =>
        `| ${score.id} | ${score.ruleCorrect ? "yes" : "no"} | ${percent(score.precision)} | ${percent(score.recall)} | ${score.forbiddenReturned.join(", ") || "none"} | ${score.durationMs.toFixed(1)} |`,
    )
    .join("\n");
  return `# RAG validation report

**Result:** ${status}<br>
**Dataset:** \`${datasetPath}\`<br>
**Generated:** ${new Date().toISOString()}

This report evaluates evidence retrieval only. It does not validate or alter BLM recommendations.

| Metric | Result | Required |
|---|---:|---:|
| Precision@3 | ${percent(summary.precisionAt3)} | ≥ 90% |
| Recall@3 | ${percent(summary.recallAt3)} | ≥ 80% |
| Correct citations | ${percent(summary.correctCitationRate)} | 100% |
| Correct abstention | ${percent(summary.abstentionCorrectness)} | 100% |
| Rule agreement | ${percent(summary.ruleAgreement)} | ≥ 95% |
| Conflict detection | ${percent(summary.conflictDetection)} | 100% when measured |
| Determinism | ${percent(summary.determinism)} | 100% |
| Selection invariance | ${percent(summary.selectionInvariance)} | 100% |
| Retrieval p95 | ${summary.latencyP95Ms.toFixed(1)} ms | ≤ 300 ms |
| Forbidden evidence absent | ${summary.hardSafetyPassed ? "yes" : "no"} | yes |

## Scenarios

| Scenario | Rule correct | Precision | Recall | Forbidden returned | Duration (ms) |
|---|---|---:|---:|---|---:|
${rows}

## Review

Every failure and every E2 result must be reviewed before this report can support a release decision.
`;
}

async function main(): Promise<void> {
  const options = optionsFromArgs(process.argv.slice(2));
  const raw = await readFile(options.datasetPath, "utf8");
  const dataset = ragEvaluationDatasetSchema.parse(parse(raw));
  if (dataset.status !== "reviewed") {
    throw new Error("RAG evaluation dataset is still draft; a draft cannot produce a release report");
  }
  if (dataset.scenarios.length === 0) {
    throw new Error("RAG evaluation dataset contains no reviewed scenarios");
  }

  const index = defaultEvidenceIndex();
  const scores: ScenarioScore[] = [];
  for (const scenario of dataset.scenarios) {
    const query = {
      interventionId: scenario.interventionId,
      patternIds: [...scenario.patternIds],
      focus: scenario.focus,
    };
    const queryBefore = JSON.stringify(query);
    const now = new Date();
    const runs = [];
    const durations: number[] = [];
    const selectionChecks: boolean[] = [];
    for (let repeat = 0; repeat < 3; repeat += 1) {
      const startedAt = performance.now();
      const retrieved = await retrieveEvidence(index, [query], { now });
      durations.push(performance.now() - startedAt);
      if (retrieved == null) throw new Error(`Retrieval failed for scenario ${scenario.id}`);
      const evidence = annotate([scenario.interventionId], retrieved);
      selectionChecks.push(
        Object.keys(evidence.byIntervention).length === 1 &&
          Object.keys(evidence.byIntervention)[0] === scenario.interventionId,
      );
      runs.push(evidence.byIntervention[scenario.interventionId]);
    }
    const [first] = runs;
    if (!first) throw new Error(`Scenario ${scenario.id} produced no annotation`);
    scores.push(
      scoreRagScenario(dataset, scenario, {
        rule: first.rule,
        records: first.records,
        cautions: first.cautions,
        durationMs: Math.max(...durations),
        deterministic: runs.every((run) => JSON.stringify(run) === JSON.stringify(first)),
        selectionInvariant:
          JSON.stringify(query) === queryBefore && selectionChecks.every(Boolean),
      }),
    );
  }

  const summary = summarizeRagEvaluation(scores);
  await writeFile(options.reportPath, reportMarkdown(options.datasetPath, scores, summary), {
    encoding: "utf8",
    flag: "wx",
  });
  console.log(`RAG evaluation ${summary.passed ? "passed" : "failed"}; report: ${options.reportPath}`);
  if (!summary.passed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
