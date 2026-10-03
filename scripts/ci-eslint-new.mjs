#!/usr/bin/env node
// Fail when a change adds ESLint errors to the .ts/.tsx files it touches (fail-on-new).
// Each changed file is linted twice with the repo's config: as it is at the merge-base and as it
// is now. Warnings never fail; cleaning up existing errors is never punished.
//
// Usage: node scripts/ci-eslint-new.mjs <base-ref>
// Exit:  0 = no new errors, 1 = new errors, 2 = lint could not run (fail closed).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * @param base Map<file, errorCount> at the merge-base (absent = file didn't exist)
 * @param head Map<file, errorCount> now (absent = file deleted)
 * @param changedFiles files the change touches
 */
export function findLintRegressions(base, head, changedFiles) {
  const regressions = [];
  for (const file of changedFiles) {
    if (!head.has(file)) continue;
    const before = base.get(file) ?? 0;
    const after = head.get(file);
    if (after > before) regressions.push({ file, base: before, head: after });
  }
  return regressions;
}

function git(args, { quiet = false } = {}) {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", quiet ? "ignore" : "inherit"],
  });
}

async function main() {
  const baseRef = process.argv[2];
  if (!baseRef) {
    console.error("usage: ci-eslint-new.mjs <base-ref>");
    process.exit(2);
  }
  const root = git(["rev-parse", "--show-toplevel"]).trim();
  const mergeBase = git(["merge-base", baseRef, "HEAD"]).trim();
  const changed = git(["diff", "--name-only", "--diff-filter=ACMR", mergeBase, "HEAD", "--", "*.ts", "*.tsx"])
    .split("\n")
    .filter(Boolean);

  const { ESLint } = await import("eslint");
  const eslint = new ESLint({ cwd: root });
  const errorsIn = (results) => results.reduce((n, r) => n + r.errorCount + r.fatalErrorCount, 0);

  const head = new Map();
  const base = new Map();
  const report = [];
  for (const file of changed) {
    if (await eslint.isPathIgnored(join(root, file))) continue;
    if (!existsSync(join(root, file))) continue;
    const headResults = await eslint.lintText(readFileSync(join(root, file), "utf8"), { filePath: join(root, file) });
    head.set(file, errorsIn(headResults));
    report.push(...headResults);
    let baseText = null;
    try {
      baseText = git(["show", `${mergeBase}:${file}`], { quiet: true });
    } catch {
      baseText = null; // new file
    }
    if (baseText !== null) {
      base.set(file, errorsIn(await eslint.lintText(baseText, { filePath: join(root, file) })));
    }
  }

  const regressions = findLintRegressions(base, head, [...head.keys()]);
  console.log(`ci-eslint-new: linted ${head.size} changed file(s) against ${mergeBase.slice(0, 7)}`);
  if (regressions.length === 0) {
    console.log("ci-eslint-new: OK (no new ESLint errors)");
    return;
  }
  const formatter = await eslint.loadFormatter("stylish");
  const failing = new Set(regressions.map((r) => join(root, r.file)));
  console.log(await formatter.format(report.filter((r) => failing.has(r.filePath))));
  for (const r of regressions) console.log(`FAIL   ${r.file}: ${r.base} -> ${r.head} errors`);
  process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(`ci-eslint-new: could not run: ${err?.message ?? err}`);
    process.exit(2);
  });
}
