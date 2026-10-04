import { describe, expect, it } from "vitest";
import { analyzeCommits, isAiAssisted, renderMarkdown } from "./ai-change-report.mjs";

type Commit = { sha: string; date: string; subject: string; body: string; files: string[] };

const day = (n: number) => new Date(Date.UTC(2026, 9, 1 + n)).toISOString();
const AI_TRAILER = "\n\nCo-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>";

function commit(over: Partial<Commit> & Pick<Commit, "sha">): Commit {
  return { date: day(0), subject: "feat: x", body: "", files: ["a.ts"], ...over };
}

describe("isAiAssisted", () => {
  it("recognises a Claude Co-Authored-By trailer, case-insensitively", () => {
    expect(isAiAssisted("feat: x\n\nco-authored-by: Claude Opus 5.5 <noreply@anthropic.com>")).toBe(true);
  });
  it("recognises an explicit AI-Assisted trailer", () => {
    expect(isAiAssisted("fix: y\n\nAI-Assisted: generated (Claude Code)")).toBe(true);
  });
  it("does not treat a human co-author or a mention in prose as AI assistance", () => {
    expect(isAiAssisted("feat: z\n\nCo-Authored-By: Jane Doe <jane@example.com>")).toBe(false);
    expect(isAiAssisted("docs: explain how we use Claude in reviews")).toBe(false);
  });
});

describe("analyzeCommits", () => {
  it("flags an AI commit that is later reverted", () => {
    const rows = analyzeCommits(
      [
        commit({ sha: "aaa1111", body: AI_TRAILER }),
        commit({ sha: "bbb2222", date: day(1), subject: 'Revert "feat: x"', body: "This reverts commit aaa1111000000000000000000000000000000000." }),
      ],
      { fixWindowDays: 7 },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sha: "aaa1111", reverted: true });
  });

  it("flags a follow-up fix touching the same files inside the window, not outside it", () => {
    const rows = analyzeCommits(
      [
        commit({ sha: "aaa1111", body: AI_TRAILER, files: ["server/x.ts", "server/y.ts"] }),
        commit({ sha: "ccc3333", date: day(3), subject: "fix: y edge case", files: ["server/y.ts"] }),
        commit({ sha: "ddd4444", date: day(20), subject: "fix: later", files: ["server/x.ts"] }),
        commit({ sha: "eee5555", date: day(2), subject: "fix: unrelated", files: ["client/z.tsx"] }),
      ],
      { fixWindowDays: 7 },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].followUpFixes).toEqual(["ccc3333"]);
    expect(rows[0].reverted).toBe(false);
  });

  it("ignores human-only commits and never counts a commit as its own follow-up", () => {
    const rows = analyzeCommits(
      [
        commit({ sha: "aaa1111", subject: "fix: human change" }),
        commit({ sha: "bbb2222", subject: "fix: ai change", body: AI_TRAILER }),
      ],
      { fixWindowDays: 7 },
    );
    expect(rows.map((r) => r.sha)).toEqual(["bbb2222"]);
    expect(rows[0].followUpFixes).toEqual([]);
  });

  it("handles an empty history", () => {
    expect(analyzeCommits([], { fixWindowDays: 7 })).toEqual([]);
  });
});

describe("renderMarkdown", () => {
  it("summarises counts and rates and lists every AI-assisted commit", () => {
    const md = renderMarkdown(
      [
        { sha: "aaa1111", date: day(0), subject: "feat: x", reverted: true, followUpFixes: [] },
        { sha: "bbb2222", date: day(1), subject: "feat: y", reverted: false, followUpFixes: ["ccc3333"] },
        { sha: "fff6666", date: day(2), subject: "feat: z", reverted: false, followUpFixes: [] },
      ],
      { totalCommits: 10, fixWindowDays: 7 },
    );
    expect(md).toContain("AI-assisted commits: 3 of 10");
    expect(md).toContain("Reverted: 1 (33%)");
    expect(md).toContain("Followed by a fix within 7 days: 1 (33%)");
    expect(md).toContain("aaa1111");
    expect(md).toContain("ccc3333");
  });

  it("does not divide by zero when there are no AI-assisted commits", () => {
    expect(renderMarkdown([], { totalCommits: 0, fixWindowDays: 7 })).toContain("AI-assisted commits: 0 of 0");
  });
});
