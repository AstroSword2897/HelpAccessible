// Feedback consolidation package 6, review case 15 (docs/FUNCTIONAL_CONFORMANCE.md §2): Talk/AAC never depends on the
// caregiver feedback, review or recommendation services, so their failure can't take Talk down (INV-1). Talk's own
// pronunciation feedback and the crisis button are part of Talk and stay allowed.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../../../..");
const TALK_FILES = [
  "client/src/pages/child/ChildTablet.tsx",
  "client/src/pages/child/tablet/TalkModePanel.tsx",
  "client/src/pages/child/tablet/TalkSupportRow.tsx",
  ...readdirSync(path.join(ROOT, "client/src/components/child"))
    .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
    .map((f) => `client/src/components/child/${f}`),
];

const FEEDBACK_MODULE =
  /use-outcome-reports|use-therapist-reviews|use-guidance-actions|use-behavior-recommendations|use-behavior-phase3|use-learner-journey|feedbackContract|outcomeReportSchemas|therapistReviewContract|interventionRules|components\/(guidance|review|behavior)\//;

const importsOf = (file: string) =>
  [...readFileSync(path.join(ROOT, file), "utf8").matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);

describe("Talk does not depend on caregiver feedback services (review case 15)", () => {
  it("scans the Talk screen and the child components", () => {
    expect(TALK_FILES.length).toBeGreaterThan(5);
    expect(importsOf("client/src/pages/child/ChildTablet.tsx").length).toBeGreaterThan(10);
  });

  it("no Talk module imports feedback, review or recommendation code", () => {
    const offenders = TALK_FILES.flatMap((f) => importsOf(f).filter((spec) => FEEDBACK_MODULE.test(spec)).map((spec) => `${f}: ${spec}`));
    expect(offenders).toEqual([]);
  });

  it("the pattern catches those modules", () => {
    for (const spec of ["@/hooks/use-outcome-reports", "@/components/guidance/PlanParts", "@shared/behavior/feedbackContract"]) {
      expect(FEEDBACK_MODULE.test(spec)).toBe(true);
    }
  });
});
