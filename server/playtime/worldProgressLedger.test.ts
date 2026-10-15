import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { recordProgressionEarned } from "./worldProgressLedger";

const SRC_PATH = join(process.cwd(), "server/playtime/worldProgressLedger.ts");

describe("recordProgressionEarned isolation", () => {
  it("never reads behavior_events, pattern IDs, or the behavioral revision counter", () => {
    const src = readFileSync(SRC_PATH, "utf8");
    expect(src).not.toMatch(/createBehaviorEvent|behavior_events|patternIds|behaviorDataRevision/);
  });

  it("never reads stars, scores or any reward mechanic", () => {
    const src = readFileSync(SRC_PATH, "utf8");
    expect(src).not.toMatch(/calculateStars|starsAwarded|lapStarLedger/);
    expect(src).not.toMatch(/\bxp\b|experiencePoints|streak|leaderboard|lootBox|multiplier/i);
  });

  it("takes exactly (childId, itemId) — never a TrialResult or a correctness flag", () => {
    expect(recordProgressionEarned.length).toBe(2);
    const src = readFileSync(SRC_PATH, "utf8");
    const fn = src.slice(src.indexOf("export async function recordProgressionEarned"));
    const sig = fn.slice(0, fn.indexOf(")") + 1);
    expect(sig).toMatch(/childId:\s*number/);
    expect(sig).toMatch(/itemId:\s*string/);
    // The sharp check: a future refactor threading trial fields through fails immediately.
    expect(sig).not.toMatch(/trial\b|correct\b|finalHelpLevel|helpLevel|promptStepCount|latency|score/i);
  });
});
