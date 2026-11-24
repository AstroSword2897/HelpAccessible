// ADR-019 §4 / consolidation package 4: a caregiver's outcome report is outcome context only. No BLM, crisis or
// rule-effectiveness module may read it, so it can never change eligibility, ranking, confidence, patterns or alerts.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
/** Directories (every non-test .ts file inside) and files that decide recommendations, crisis or rule monitoring. */
const GUARDED = [
  "shared/behavior/engine",
  "shared/behavior/journey",
  "shared/behavior/interventionRules.ts",
  "shared/behavior/ruleEffectiveness.ts",
  "server/behaviorPhase3.ts",
  "server/behaviorPipelineCache.ts",
  "server/crisisEngine.ts",
  "server/crisisBehaviorInput.ts",
  "server/crisisHumanSignal.ts",
  "server/behavior/ruleEffectivenessJob.ts",
];
const OUTCOME_REPORT_REFERENCE = /outcome[_-]?reports?\b|OutcomeReport|caregiver_outcome_reports/i;
/** Package 5: therapist reviews are a professional record for the caregiver, never a BLM input either. */
const THERAPIST_REVIEW_REFERENCE = /therapist[_-]?reviews?\b|TherapistReview|reviewDecision/i;

function sourceFiles(rel: string): string[] {
  const abs = path.join(ROOT, rel);
  if (!statSync(abs).isDirectory()) return [rel];
  return readdirSync(abs).flatMap((name) => {
    const child = path.join(rel, name);
    if (statSync(path.join(ROOT, child)).isDirectory()) return sourceFiles(child);
    return child.endsWith(".ts") && !child.endsWith(".test.ts") ? [child] : [];
  });
}

describe("caregiver outcome reports never reach the BLM, crisis or rule effectiveness (ADR-019 §4)", () => {
  const files = GUARDED.flatMap(sourceFiles);

  it("scans real files", () => {
    expect(files.length).toBeGreaterThan(20);
    expect(files).toContain("shared/behavior/engine/pipeline.ts");
  });

  it("no guarded module mentions outcome reports", () => {
    const offenders = files.filter((f) => OUTCOME_REPORT_REFERENCE.test(readFileSync(path.join(ROOT, f), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("no guarded module mentions therapist reviews (package 5)", () => {
    const offenders = files.filter((f) => THERAPIST_REVIEW_REFERENCE.test(readFileSync(path.join(ROOT, f), "utf8")));
    expect(offenders).toEqual([]);
    for (const s of ["listTherapistReviews", "therapist_reviews", "TherapistReviewRow"]) expect(THERAPIST_REVIEW_REFERENCE.test(s)).toBe(true);
  });

  // Package 6, review case 13: adaptive UI state is not a BLM input, so changing it can't change BLM decisions.
  it("no guarded module imports adaptive code", () => {
    const ADAPTIVE_IMPORT = /from\s+["'][^"']*(\/adaptive\/|adaptiveEngine|use-adaptive)/;
    const offenders = files.filter((f) => ADAPTIVE_IMPORT.test(readFileSync(path.join(ROOT, f), "utf8")));
    expect(offenders).toEqual([]);
    expect(ADAPTIVE_IMPORT.test('import { x } from "@shared/adaptive/supportLevelUi";')).toBe(true);
  });

  it("the pattern catches the names a reader would use", () => {
    for (const s of ["listCaregiverOutcomeReports", "caregiver_outcome_reports", "outcome-reports", "OutcomeReport"]) {
      expect(OUTCOME_REPORT_REFERENCE.test(s)).toBe(true);
    }
  });
});
