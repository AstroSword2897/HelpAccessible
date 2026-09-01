import type { EvaluatorVerdict } from "./evaluator";

export type CampaignMissionResult = {
  testId: string;
  verdict: EvaluatorVerdict;
  severity: string;
  failures: Array<{ layer: string; expected: string; actual: string }>;
};

export type CampaignReport = {
  generatedAt: string;
  missionCount: number;
  passed: number;
  failed: number;
  untestable: number;
  missions: CampaignMissionResult[];
};

export function buildCampaignReport(results: CampaignMissionResult[]): CampaignReport {
  const passed = results.filter((r) => r.verdict === "PASS").length;
  const failed = results.filter((r) => r.verdict === "FAIL" || r.verdict === "PARTIAL").length;
  const untestable = results.filter((r) => r.verdict === "UNTESTABLE").length;
  return {
    generatedAt: new Date().toISOString(),
    missionCount: results.length,
    passed,
    failed,
    untestable,
    missions: results,
  };
}

export function formatCampaignMarkdown(report: CampaignReport): string {
  const lines = [
    `# MAPS campaign report`,
    ``,
    `Generated: ${report.generatedAt}`,
    ``,
    `| Metric | Count |`,
    `|--------|-------|`,
    `| Missions | ${report.missionCount} |`,
    `| PASS | ${report.passed} |`,
    `| FAIL/PARTIAL | ${report.failed} |`,
    `| UNTESTABLE | ${report.untestable} |`,
    ``,
    `## Missions`,
    ``,
  ];
  for (const m of report.missions) {
    lines.push(`- **${m.testId}** — ${m.verdict} (${m.severity})`);
    for (const f of m.failures) {
      lines.push(`  - ${f.layer}: expected ${f.expected}, got ${f.actual}`);
    }
  }
  return lines.join("\n");
}
