import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assessmentAdaptiveCohortUserIds,
  isAssessmentAdaptiveScoringEnabled,
  isAssessmentAiAnalysisEnabled,
  isAssessmentCatShadowEnabled,
  isAssessmentItemCaptureEnabled,
  isAssessmentRaschShadowEnabled,
  readAssessmentGateVerdict,
} from "./flags";

describe("assessment flags", () => {
  it("defaults all feature flags OFF", () => {
    const env = {} as NodeJS.ProcessEnv;
    expect(isAssessmentItemCaptureEnabled(env)).toBe(false);
    expect(isAssessmentRaschShadowEnabled(env)).toBe(false);
    expect(isAssessmentCatShadowEnabled(env)).toBe(false);
    expect(isAssessmentAdaptiveScoringEnabled(env)).toBe(false);
  });

  it("keeps external AI analysis off unless ASSESSMENT_AI_ANALYSIS is explicitly on (VERIFY-4)", () => {
    expect(isAssessmentAiAnalysisEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(isAssessmentAiAnalysisEnabled({ OPENAI_API_KEY: "k" } as NodeJS.ProcessEnv)).toBe(false);
    for (const off of ["", "0", "false", "no", "on", "enabled"]) {
      expect(isAssessmentAiAnalysisEnabled({ ASSESSMENT_AI_ANALYSIS: off } as NodeJS.ProcessEnv), off).toBe(false);
    }
    for (const on of ["1", "true", "YES"]) {
      expect(isAssessmentAiAnalysisEnabled({ ASSESSMENT_AI_ANALYSIS: on } as NodeJS.ProcessEnv), on).toBe(true);
    }
  });

  it("enables capture/shadow when env is 1", () => {
    const env = {
      ASSESSMENT_ITEM_CAPTURE: "1",
      ASSESSMENT_RASCH_SHADOW: "true",
      ASSESSMENT_CAT_SHADOW: "yes",
    } as NodeJS.ProcessEnv;
    expect(isAssessmentItemCaptureEnabled(env)).toBe(true);
    expect(isAssessmentRaschShadowEnabled(env)).toBe(true);
    expect(isAssessmentCatShadowEnabled(env)).toBe(true);
  });

  it("forces adaptive OFF when GATE_VERDICT is not VERIFIED", () => {
    const root = mkdtempSync(join(tmpdir(), "assess-gate-"));
    mkdirSync(join(root, "docs/assessment"), { recursive: true });
    writeFileSync(
      join(root, "docs/assessment/GATE_VERDICT.json"),
      JSON.stringify({ status: "NOT_VERIFIED" }),
    );
    const env = { ASSESSMENT_ADAPTIVE_SCORING: "1" } as NodeJS.ProcessEnv;
    // Point cwd-relative reader by temporarily chdir is fragile; use readAssessmentGateVerdict(root)
    expect(readAssessmentGateVerdict(root).status).toBe("NOT_VERIFIED");
    // Adaptive helper always reads from process.cwd — assert via gate helper + env combo contract:
    // when gate is NOT_VERIFIED, adaptive must stay false even if env is on.
    const prev = process.cwd();
    try {
      process.chdir(root);
      expect(isAssessmentAdaptiveScoringEnabled(env)).toBe(false);
    } finally {
      process.chdir(prev);
    }
  });

  it("parses adaptive cohort allowlist", () => {
    expect(assessmentAdaptiveCohortUserIds({} as NodeJS.ProcessEnv)).toEqual([]);
    expect(
      assessmentAdaptiveCohortUserIds({
        ASSESSMENT_ADAPTIVE_COHORT_USER_IDS: "1, 2, x, 3",
      } as NodeJS.ProcessEnv),
    ).toEqual([1, 2, 3]);
  });
});
