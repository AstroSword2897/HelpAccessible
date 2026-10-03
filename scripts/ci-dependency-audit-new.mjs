#!/usr/bin/env node
// Fail when a change adds high/critical npm advisories (production deps) that the base doesn't have.
// Fail-on-new: advisories already present on the base are reported but don't block, so the gate
// can be required today without first clearing the existing backlog.
//
// Usage: node scripts/ci-dependency-audit-new.mjs <base-ref>
// Exit:  0 = no new high/critical advisories, 1 = new advisories, 2 = audit could not run (fail closed).
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BLOCKING = new Set(["high", "critical"]);

/**
 * Advisories of blocking severity from `npm audit --json` output, keyed by advisory id.
 * Throws when the output is not a usable audit report, so the caller fails closed.
 */
export function blockingAdvisories(auditJson) {
  const report = typeof auditJson === "string" ? JSON.parse(auditJson) : auditJson;
  if (!report || typeof report !== "object" || report.error || !report.vulnerabilities) {
    throw new Error(`npm audit did not return a report: ${JSON.stringify(report?.error ?? report).slice(0, 300)}`);
  }
  const found = new Map();
  for (const vuln of Object.values(report.vulnerabilities)) {
    for (const via of vuln.via ?? []) {
      if (typeof via !== "object" || !BLOCKING.has(via.severity)) continue;
      const id = String(via.source ?? via.url ?? `${via.name}:${via.title}`);
      found.set(id, { id, severity: via.severity, package: via.name, title: via.title, url: via.url, range: via.range });
    }
  }
  return found;
}

/** Advisories in head that are not in base. */
export function newAdvisories(baseJson, headJson) {
  const base = baseJson == null ? new Map() : blockingAdvisories(baseJson);
  const head = blockingAdvisories(headJson);
  return [...head.values()].filter((a) => !base.has(a.id));
}

function git(args, opts = {}) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
}

function npmAudit(cwd) {
  try {
    return execFileSync("npm", ["audit", "--package-lock-only", "--omit=dev", "--json"], {
      cwd,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    // npm audit exits 1 when vulnerabilities exist; the JSON report is still on stdout.
    if (err.stdout) return err.stdout;
    throw err;
  }
}

function fileAt(ref, path) {
  try {
    return git(["show", `${ref}:${path}`], { stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

function main() {
  const baseRef = process.argv[2];
  if (!baseRef) {
    console.error("usage: ci-dependency-audit-new.mjs <base-ref>");
    process.exit(2);
  }
  const root = git(["rev-parse", "--show-toplevel"]).trim();
  const mergeBase = git(["merge-base", baseRef, "HEAD"]).trim();
  const lockfiles = git(["ls-files", "package-lock.json", "**/package-lock.json"], { cwd: root })
    .split("\n")
    .filter((p) => p && !p.includes("node_modules/"));

  const tmp = mkdtempSync(join(tmpdir(), "dep-audit-"));
  let blocking = 0;
  try {
    for (const lock of lockfiles) {
      const dir = dirname(lock);
      const manifest = dir === "." ? "package.json" : `${dir}/package.json`;
      const changed = git(["diff", "--name-only", mergeBase, "HEAD", "--", lock, manifest], { cwd: root }).trim();
      if (!changed) {
        console.log(`skip   ${lock} (unchanged since ${mergeBase.slice(0, 7)})`);
        continue;
      }

      const headJson = npmAudit(join(root, dir));
      const baseLock = fileAt(mergeBase, lock);
      const baseManifest = fileAt(mergeBase, manifest);
      let baseJson = null;
      if (baseLock && baseManifest) {
        const baseDir = join(tmp, dir.replace(/\//g, "__") || "root");
        mkdirSync(baseDir, { recursive: true });
        writeFileSync(join(baseDir, "package.json"), baseManifest);
        writeFileSync(join(baseDir, "package-lock.json"), baseLock);
        baseJson = npmAudit(baseDir);
      }

      const added = newAdvisories(baseJson, headJson);
      if (added.length === 0) {
        console.log(`ok     ${lock} (no new high/critical advisories)`);
        continue;
      }
      blocking += added.length;
      console.log(`FAIL   ${lock}: ${added.length} new high/critical advisor${added.length === 1 ? "y" : "ies"}`);
      for (const a of added) {
        console.log(`       [${a.severity}] ${a.package} ${a.range ?? ""} - ${a.title} ${a.url ?? ""}`);
      }
    }
  } catch (err) {
    console.error(`dependency audit could not run: ${err.message}`);
    process.exit(2);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  process.exit(blocking > 0 ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
