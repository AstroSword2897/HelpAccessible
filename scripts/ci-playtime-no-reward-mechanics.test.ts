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
    // An underscore is a word boundary in snake_case and SCREAMING_CASE names (review of PR #219).
    ["const total_xp = 10;", "XP"],
    ["const MY_XP = 10;", "XP"],
    ["const earned_xp_today = 10;", "XP"],
    ["const my_Xp = 1;", "XP"],
    ["const MY_XP_VALUE = 10;", "XP"],
    ["const XP_VALUE = 10;", "XP"],
    // Points and currency: a count that is spent or shown as a score (review of PR #219).
    ["const points = 10;", "points"],
    ["const totalPoints = 10;", "points"],
    ["const points_earned = 10;", "points"],
    ["const currency = 10;", "currency"],
    ["const virtualCurrency = 10;", "currency"],
    // Progression must not be decided by how a trial went: reading the result is the coupling.
    ["const unlocked = trial.correct;", "trial result"],
    ["if (result.isCorrect) unlock(item);", "trial result"],
    ["const earned = trial.finalHelpLevel === 'INDEPENDENT';", "trial result"],
    ["const quick = trial.firstResponseLatencyMs < 2000;", "trial result"],
    ["const tidy = trial.errorCorrectionCount === 0;", "trial result"],
    ["const hinted = trial.promptStepCount > 0;", "trial result"],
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
    // Words that merely contain xp / point / coin / correct, and ordinary names.
    "const prefix_xpath_unused = 1;",
    "const exp_value = 1;",
    "const exp = claims.exp;",
    "const concurrency = 4;",
    "const MAX_CONCURRENCY = 4;",
    "const expiry_date = 1;",
    "const pointerEvents = 'none';",
    "const endpoints = [];",
    "const checkpoint = 1;",
    "const viewpoint = 1;",
    "const mountPoint = document.body;",
    "const correctedSpelling = 'x';",
    "const incorrectly = false;",
    "const currentLocation = 'train_station';",
    "const trialId = 'abc';",
  ])("ignores %s", (source) => {
    expect(flags(source)).toEqual([]);
  });
});

describe("template literals: ${...} is code, so comments inside it are comments", () => {
  it.each([
    "const text = `${/* no streak */ 1}`;",
    "const text = `${1 /* xp */}`;",
    "const text = `a ${ `b ${ /* streak */ 2 }` } c`;",
    "const text = `${ { a: 1 }.a /* streak */ }`;",
    "const text = `${ 1 // streak\n}`;",
    // After the expression ends, the template resumes and then closes: the comment that follows
    // is a comment. (A scanner that never leaves the expression, or resumes as code, reads the
    // closing backtick or the apostrophe as a new string and keeps the comment.)
    "const text = `${1}`; // never a streak",
    "const text = `${1} it's`; // never a streak",
    "const text = `a ${ { x: 1 }.x } b`; /* never a streak */",
  ])("ignores a comment inside the expression of %s", (source) => {
    expect(flags(source)).toEqual([]);
  });

  it.each([
    ["const text = `${streakCount}`;", "streak"],
    ["const text = `${ /* note */ totalXP }`;", "XP"],
    ["const text = `a ${ `b ${ comboCount }` } c`;", "combo"],
  ])("still flags code inside the expression of %s", (source, label) => {
    expect(flags(source)).toContain(label);
  });

  it("closes the expression at its own brace, so text after the template is code again", () => {
    expect(flags("const a = `${ { x: 1 }.x }`; // fine\nconst streakCount = 1;")).toEqual(["streak"]);
  });

  it("does not treat // inside template text as a comment", () => {
    expect(flags("const u = `http://a/${1}`; const streakCount = 1;")).toContain("streak");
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
