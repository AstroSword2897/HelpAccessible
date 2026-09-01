import { describe, expect, it } from "vitest";
import { evaluateMission } from "./evaluator";
import { reproduceVerdict } from "./reproducer";
import { buildCampaignReport } from "./report";

describe("MAPS evaluator", () => {
  it("returns UNTESTABLE when infra blocked", () => {
    expect(evaluateMission({ testId: "x", failures: [], blockedReason: "login" })).toBe("UNTESTABLE");
  });

  it("reproducer ignores actor verdict when it disagrees", () => {
    const result = reproduceVerdict({
      testId: "y",
      failures: [{ layer: "ui", expected: "ok", actual: "fail" }],
      actorVerdict: "PASS",
    });
    expect(result.independent).toBe("FAIL");
    expect(result.actorAgrees).toBe(false);
  });

  it("builds campaign report counts", () => {
    const report = buildCampaignReport([
      { testId: "a", verdict: "PASS", severity: "major", failures: [] },
      { testId: "b", verdict: "FAIL", severity: "critical", failures: [] },
    ]);
    expect(report.passed).toBe(1);
    expect(report.failed).toBe(1);
  });
});
