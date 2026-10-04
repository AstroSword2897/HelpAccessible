#!/usr/bin/env node
// Downstream-quality report for AI-assisted commits (precaution 17: track AI-originated changes).
// An AI-assisted commit is one with a Claude Co-Authored-By trailer or an "AI-Assisted:" trailer.
// For each, it reports whether the commit was later reverted and which `fix` commits touching the
// same files landed within the window — a cheap proxy for defects, not a verdict on any change.
//
// Usage: node scripts/ai-change-report.mjs [--since 90.days] [--fix-window-days 7] [--ref HEAD]
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const AI_TRAILER = /^(co-authored-by:\s*claude\b.*|ai-assisted:\s*\S.*)$/im;
const REVERT = /this reverts commit ([0-9a-f]{7,40})/gi;
const FIX_SUBJECT = /^fix(\(.+\))?!?:/i;

export function isAiAssisted(message) {
  return AI_TRAILER.test(message);
}

/**
 * @param commits chronological (oldest first): { sha, date (ISO), subject, body, files[] }
 * @returns one row per AI-assisted commit: { sha, date, subject, reverted, followUpFixes[] }
 */
export function analyzeCommits(commits, { fixWindowDays }) {
  const windowMs = fixWindowDays * 24 * 60 * 60 * 1000;
  const revertedPrefixes = [];
  for (const c of commits) {
    for (const m of `${c.subject}\n${c.body}`.matchAll(REVERT)) revertedPrefixes.push(m[1].toLowerCase());
  }
  const isReverted = (sha) =>
    revertedPrefixes.some((p) => p.startsWith(sha.toLowerCase()) || sha.toLowerCase().startsWith(p));

  const rows = [];
  commits.forEach((c, i) => {
    if (!isAiAssisted(`${c.subject}\n${c.body}`)) return;
    const start = Date.parse(c.date);
    const files = new Set(c.files);
    const followUpFixes = commits
      .slice(i + 1)
      .filter((later) => {
        const t = Date.parse(later.date);
        return (
          t - start <= windowMs &&
          FIX_SUBJECT.test(later.subject) &&
          later.files.some((f) => files.has(f))
        );
      })
      .map((later) => later.sha);
    rows.push({ sha: c.sha, date: c.date, subject: c.subject, reverted: isReverted(c.sha), followUpFixes });
  });
  return rows;
}

const pct = (n, d) => (d === 0 ? "n/a" : `${Math.round((n / d) * 100)}%`);

export function renderMarkdown(rows, { totalCommits, fixWindowDays }) {
  const reverted = rows.filter((r) => r.reverted).length;
  const withFix = rows.filter((r) => r.followUpFixes.length > 0).length;
  const lines = [
    "# AI-assisted change report",
    "",
    `- AI-assisted commits: ${rows.length} of ${totalCommits}`,
    `- Reverted: ${reverted} (${pct(reverted, rows.length)})`,
    `- Followed by a fix within ${fixWindowDays} days: ${withFix} (${pct(withFix, rows.length)})`,
    "",
    "A follow-up fix touching the same files is a signal to look at, not proof of a defect.",
    "",
    "| Commit | Date | Subject | Reverted | Follow-up fixes |",
    "|---|---|---|---|---|",
    ...rows.map(
      (r) =>
        `| ${r.sha} | ${r.date.slice(0, 10)} | ${r.subject.replace(/\|/g, "\\|")} | ${r.reverted ? "yes" : "no"} | ${
          r.followUpFixes.join(", ") || "-"
        } |`,
    ),
  ];
  return lines.join("\n");
}

function readCommits({ since, ref }) {
  const SEP = "\u001e";
  const out = execFileSync(
    "git",
    ["log", "--no-merges", "--reverse", `--since=${since}`, `--format=${SEP}%h%x1f%aI%x1f%s%x1f%b%x1f`, "--name-only", ref],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  return out
    .split(SEP)
    .filter((chunk) => chunk.trim())
    .map((chunk) => {
      const [sha, date, subject, body, rest = ""] = chunk.split("\u001f");
      return { sha, date, subject, body, files: rest.split("\n").map((s) => s.trim()).filter(Boolean) };
    });
}

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const fixWindowDays = Number(arg("--fix-window-days", "7"));
  const commits = readCommits({ since: arg("--since", "90.days"), ref: arg("--ref", "HEAD") });
  const rows = analyzeCommits(commits, { fixWindowDays });
  console.log(renderMarkdown(rows, { totalCommits: commits.length, fixWindowDays }));
}
