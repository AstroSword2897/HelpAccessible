#!/usr/bin/env node
/**
 * Plan 0.1: prints the walled BLM paths an owner-approved exception currently allows, one per line, for the wall
 * guards (ci-playtime-blm-untouched.sh, ci-assessment-blm-untouched.sh).
 *
 * An entry counts only when its approvedBy is filled in and its rulesetVersion equals RULESET_VERSION, so a wall
 * change always comes with a rule-set version bump and the owner's name. A malformed file fails (exit 1): the
 * guards then allow nothing.
 *
 * Usage: node scripts/blm-wall-exceptions.mjs [exceptionsFile] [rulesetVersionFile]
 */
import { readFileSync } from "node:fs";

const [exceptionsPath = "release/blm-wall-exceptions.json", versionPath = "shared/behavior/rulesetVersion.ts"] =
  process.argv.slice(2);

function fail(message) {
  console.error(`blm-wall-exceptions: ${message}`);
  process.exit(1);
}

const versionMatch = readFileSync(versionPath, "utf8").match(/export const RULESET_VERSION\s*=\s*"([^"]+)"/);
if (!versionMatch) fail(`no RULESET_VERSION in ${versionPath}`);
const currentVersion = versionMatch[1];

let file;
try {
  file = JSON.parse(readFileSync(exceptionsPath, "utf8"));
} catch (err) {
  fail(`cannot read ${exceptionsPath}: ${err instanceof Error ? err.message : String(err)}`);
}
if (file?.version !== 1 || !Array.isArray(file.exceptions)) fail(`${exceptionsPath} must have version 1 and an exceptions array`);

const allowed = new Set();
for (const entry of file.exceptions) {
  const valid =
    typeof entry?.ticket === "string" &&
    typeof entry.rulesetVersion === "string" &&
    typeof entry.approvedBy === "string" &&
    Array.isArray(entry.paths) &&
    entry.paths.every((p) => typeof p === "string" && p.length > 0);
  if (!valid) fail(`malformed entry: ${JSON.stringify(entry)}`);
  if (entry.approvedBy.trim() === "") {
    console.error(`blm-wall-exceptions: ${entry.ticket} is not approved yet (approvedBy is empty)`);
    continue;
  }
  if (entry.rulesetVersion !== currentVersion) {
    console.error(`blm-wall-exceptions: ${entry.ticket} is for ${entry.rulesetVersion}, current is ${currentVersion}`);
    continue;
  }
  for (const p of entry.paths) allowed.add(p);
}
for (const p of [...allowed].sort()) console.log(p);
