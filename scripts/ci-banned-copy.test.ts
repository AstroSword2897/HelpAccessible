/** @vitest-environment node */
/**
 * AUX-128 F-1a: the banned user-facing copy scan (rule 6). See docs/backlog/AUX-128.md §1a.
 */
import { describe, expect, it } from "vitest";
import {
  BANNED_COPY_WORDS,
  EXCLUDED_FILES,
  KNOWN_VIOLATIONS,
  compareWithKnown,
  findBannedCopy,
  isExcluded,
  scanRepository,
} from "./ci-banned-copy.mjs";

const words = (source: string, file = "client/src/pages/Example.tsx") =>
  findBannedCopy(source, file).map((f: { word: string }) => f.word.toLowerCase());

describe("findBannedCopy", () => {
  it("finds a banned word in every readable string kind", () => {
    expect(words(`export const title = "Child seems dysregulated";`)).toEqual(["dysregulated"]);
    expect(words("export const t = `Feeling ${level} stress today`;")).toEqual(["stress"]);
    expect(words("export const t = `${name} had a meltdown`;")).toEqual(["meltdown"]);
    expect(words(`export const C = () => <p>Signs of anxiety</p>;`)).toEqual(["anxiety"]);
    expect(words(`toast({ title: "Low MOTIVATION noticed" });`)).toEqual(["motivation"]);
    // A string nested inside ${…} is scanned too, and reported once.
    expect(words("const t = `Hi ${c ? \"a meltdown\" : \"calm\"} there`;")).toEqual(["meltdown"]);
  });

  it("bans crisis copy that promises more than the system knows (P0-4)", () => {
    expect(words(`notify("Help is on the way", "A grown-up has been notified.");`)).toEqual(["help is on the way", "has been notified"]);
    expect(words(`const m = "A grown-up already knows.";`)).toEqual(["already knows"]);
    expect(words(`const m = "A grown-up was just notified. Help is coming.";`)).toEqual(["was just notified", "help is coming"]);
    expect(words(`const m = "Your message was recorded for your grown-up.";`)).toEqual([]);
  });

  it("catches close variants of a false assurance, across any whitespace (#295 review)", () => {
    const norm = (src: string) => words(src).map((w) => w.replace(/\s+/g, " "));
    expect(norm(`notify("Help is on its way", "Your grown-up was notified.");`)).toEqual(["help is on its way", "was notified"]);
    expect(norm(`const m = "Your grown-ups were notified and have been notified.";`)).toEqual(["were notified", "have been notified"]);
    expect(norm(`const m = "Your teacher has been alerted. A grown-up was alerted.";`)).toEqual(["has been alerted", "was alerted"]);
    expect(norm("const C = () => <p>help is\n    on the way</p>;")).toEqual(["help is on the way"]);
    expect(norm(`const m = "help  is   coming";`)).toEqual(["help is coming"]);
    expect(norm(`const m = "We notified nobody yet; your message is recorded.";`)).toEqual([]);
  });

  it("covers rule 6's words and the listed inflections, whole words only", () => {
    expect(BANNED_COPY_WORDS).toEqual(
      expect.arrayContaining(["stress", "overwhelmed", "dysregulated", "anxiety", "meltdown", "noncompliance", "motivation"]),
    );
    expect(words(`const a = "stressed, overwhelming, non-compliance";`)).toEqual(["stressed", "overwhelming", "non-compliance"]);
    // "distress" is a different word: distress tiles must not trip the scan.
    expect(words(`const a = "Distress tile tapped";`)).toEqual([]);
  });

  it("ignores comments, identifiers, property keys and import paths", () => {
    const source = [
      `// a stress comment`,
      `/* meltdown in a block comment */`,
      `import { anxietyScale } from "./motivation/stress";`,
      `const stressLevel = 1;`,
      `const map = { "meltdown": 1, motivation: 2 };`,
      `export const safe = "Calm and steady";`,
    ].join("\n");
    expect(words(source)).toEqual([]);
  });

  it("reports the line and the string", () => {
    const [finding] = findBannedCopy(`\n\nconst s = "Avoid a meltdown";`, "shared/x.ts");
    expect(finding).toMatchObject({ line: 3, text: "Avoid a meltdown" });
  });
});

describe("exclusions and known violations", () => {
  it("excludes ban-list definitions, input classifiers and child AAC vocabulary, each with a reason", () => {
    for (const entry of EXCLUDED_FILES) expect(entry.reason.length).toBeGreaterThan(20);
    expect(isExcluded("shared/instructional-safety/mlTargetLabels.ts")).toBe(true);
    expect(isExcluded("shared/communicationBoards/phrases.ts")).toBe(true);
    expect(isExcluded("client/src/lib/aacTileIcons.tsx")).toBe(true);
    expect(isExcluded("client/src/pages/dashboard/Overview.tsx")).toBe(false);
  });

  it("every known violation names its owner decision (a DR record or a V1 plan item)", () => {
    for (const entry of KNOWN_VIOLATIONS) expect(entry.decision).toMatch(/^(DR-\d+|Plan \d+\.\d+)/);
  });

  it("fails on a new violation and on a known one that disappeared", () => {
    const known = [{ file: "a.ts", text: "old meltdown copy", decision: "DR-20" }];
    const found = [
      { file: "a.ts", line: 1, word: "meltdown", text: "old meltdown copy" },
      { file: "b.ts", line: 4, word: "stress", text: "new stress copy" },
    ];
    expect(compareWithKnown(found, known)).toEqual({ unexpected: [found[1]], stale: [] });
    expect(compareWithKnown([], known)).toEqual({ unexpected: [], stale: known });
  });
});

describe("the repository today", () => {
  it("has no banned copy beyond the recorded known violations", () => {
    const { unexpected, stale } = compareWithKnown(scanRepository(), KNOWN_VIOLATIONS);
    expect(unexpected).toEqual([]);
    expect(stale).toEqual([]);
  });
});
