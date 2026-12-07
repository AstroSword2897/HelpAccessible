/** docs/CAREGIVER_WORDING.md: support levels are setup settings, not clinical categories. */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ASSESSMENT_RESULT_SOURCE, SUPPORT_LEVEL_COPY, supportLevelLabel } from "./supportLevelCopy";

const ROOT = join(__dirname, "../../..");

describe("support-level copy", () => {
  it("labels the three levels by day-to-day support, with no 'Level N' or 'amount of help'", () => {
    expect([1, 2, 3].map((l) => supportLevelLabel(l))).toEqual([
      "Lower day-to-day support",
      "Moderate day-to-day support",
      "Higher day-to-day support",
    ]);
    for (const { title, description } of Object.values(SUPPORT_LEVEL_COPY)) {
      expect(`${title} ${description}`).not.toMatch(/Level \d|amount of help|social communication|flexibility|marked differences/i);
    }
  });

  it("describes what the app does at each level, not the child", () => {
    expect(SUPPORT_LEVEL_COPY[1].description).toMatch(/fewer prompts/i);
    expect(SUPPORT_LEVEL_COPY[3].description).toMatch(/step-by-step/i);
  });

  it("says the result comes only from the caregiver's answers", () => {
    expect(ASSESSMENT_RESULT_SOURCE).toBe("These results come only from your answers. They are not a medical or professional assessment.");
  });

  it("an unknown level has no made-up label", () => {
    expect(supportLevelLabel(7)).toBeNull();
    expect(supportLevelLabel(null)).toBeNull();
  });
});

describe("no screen keeps its own copy of the old labels, the AI analysis button or a 'clinical team'", () => {
  const files = execFileSync("git", ["ls-files", "client/src"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f));

  it.each([
    ["amount of help", /amount of help/i],
    ["the AI analysis button", /Run AI analysis|AI analysis summary/],
    ["our clinical team", /our clinical team/i],
  ])("%s appears in no client source file", (_label, pattern) => {
    const hits = files.filter((f) => pattern.test(readFileSync(join(ROOT, f), "utf8")));
    expect(hits).toEqual([]);
  });
});
