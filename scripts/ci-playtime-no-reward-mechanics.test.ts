/**
 * The wall that enforces AU-PLAY-05's prohibited-mechanics list is only worth having if it
 * actually fires. An earlier bash version of this check used `\b`, which this repo's grep does
 * not support in ERE mode, so it silently passed a real violation. These cases pin both halves:
 * what must fail, and what must not.
 */
import { describe, expect, it } from "vitest";
// @ts-expect-error — plain .mjs script, no type declarations by design.
import { findViolations, scanRepository, SEARCH_PATHS, stripComments } from "./ci-playtime-no-reward-mechanics.mjs";

const flags = (src: string): string[] =>
  (findViolations(src) as Array<{ label: string }>).map((v) => v.label);

describe("prohibited-mechanics wall catches real violations", () => {
  it.each([
    ["const streakCount = 3;", "streak"],
    ["const dayStreak = computeStreak();", "streak"],
    ["const xp = 1;", "XP"],
    ["const totalXP = 1;", "XP"],
    ["const earnedXp = 1;", "XP"],
    ["const xpGain = 1;", "XP"],
    ["const XP_TOTAL = 1;", "XP"],
    ["showLeaderboard(children);", "leaderboard"],
    ["openLootBox();", "loot box"],
    ["const loot_box = 1;", "loot box"],
    ["const scoreMultiplier = 2;", "multiplier"],
    ["const comboCount = 2;", "combo"],
    ["const engagementScore = 0.5;", "inferred engagement"],
    ["const emotionEstimate = read();", "inferred emotion"],
    ["const inferredPreference = guess();", "inferred preference"],
    ["const experiencePoints = 10;", "experience points"],
    ["const randomReward = pick();", "random reward"],
    ["const rewardChain = [];", "reward chain"],
    ["const predictPreference = guess();", "inferred preference"],
  ])("flags %s", (source, label) => {
    expect(flags(source)).toContain(label);
  });
});

describe("prohibited-mechanics wall does not fire on innocent code", () => {
  it.each([
    "export const PROGRESSION_CATALOG = [];",
    "import { explore } from './x';",
    "const expanded = expectSomething();",
    "const re = new RegExp('x');",
    "const comboBox = document.querySelector('select');",
    "const experienceOfTheChild = describe();",
    "const complexityLevel = 3;",
    "const maxParticles = 24;",
  ])("ignores %s", (source) => {
    expect(flags(source)).toEqual([]);
  });
});

describe("comments explain rules without tripping them", () => {
  it("ignores a line comment naming banned mechanics", () => {
    expect(flags("// never a streak, leaderboard or loot box")).toEqual([]);
  });

  it("ignores a block comment naming banned mechanics", () => {
    expect(flags("/* no XP, no multiplier, no combo */")).toEqual([]);
  });

  it("still flags code that follows a comment on the same line", () => {
    expect(flags("const streakCount = 1; // tracked here")).toContain("streak");
  });

  it("keeps line numbers truthful when stripping comments", () => {
    const src = ["/* a", "   multi", "   line */", "const streakCount = 1;"].join("\n");
    const found = findViolations(src) as Array<{ line: number }>;
    expect(found[0]?.line).toBe(4);
  });

  it("does not mistake a URL's // for a comment", () => {
    expect(stripComments("const u = 'https://example.com/streak';")).toContain("streak");
  });

  // A comment marker inside a string is not a comment; treating it as one hid real code.
  it.each([
    ['const sep = "//"; const streakCount = 1;', "streak"],
    ["const sep = '//'; const xp = 1;", "XP"],
    ["const tpl = `//`; const leaderboard = [];", "leaderboard"],
    ['const open = "/*"; const lootBox = 1; const close = "*/";', "loot box"],
    ['const q = "say \\"//\\" here"; const streakCount = 1;', "streak"],
  ])("still flags code after a comment marker inside a string: %s", (source, label) => {
    expect(flags(source)).toContain(label);
  });
});

describe("the wall scans the real files", () => {
  it("every listed file exists and is clean today", () => {
    const result = scanRepository() as { checked: number; missing: string[]; violations: unknown[] };
    expect(result.missing).toEqual([]);
    expect(result.checked).toBe((SEARCH_PATHS as string[]).length);
    expect(result.violations).toEqual([]);
  });

  it("reports a missing file instead of skipping it", () => {
    const result = scanRepository(["does/not/exist.ts"]) as { checked: number; missing: string[] };
    expect(result.missing).toEqual(["does/not/exist.ts"]);
    expect(result.checked).toBe(0);
  });
});
