/**
 * AU-PLAY-05 explicitly prohibits a list of engagement mechanics in Playtime's progression,
 * collection and customization code. This turns that list into a wall rather than a promise.
 *
 * Banned, and why:
 *   xp / experience points           progression here is "you found this thing", not a number
 *   streak                           punishes days away; a child must be able to stop
 *   leaderboard                      no comparing children to each other
 *   loot box / random reward         every find is deterministic and earned by a known action
 *   multiplier / combo               reward chains that pull for "one more go"
 *   engagement / emotion inference   nothing may be awarded from inferred state
 *   preference inference             customization is chosen, never guessed from gameplay
 *
 * Implemented in JS rather than grep on purpose: the patterns need real word boundaries
 * (`export` and `experience` both contain "xp"), and `\b` is not portable across the greps
 * this repo runs on — an earlier bash version of this check silently passed a real violation.
 *
 * Comments are stripped before scanning, so a comment explaining a rule ("never a streak") does
 * not trip it; only code does.
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const SEARCH_PATHS = [
  "shared/learn-and-play/worldProgression.ts",
  "shared/learn-and-play/worldCustomization.ts",
  "shared/learn-and-play/worldState.ts",
  "server/playtime/worldProgressLedger.ts",
  "server/playtime/worldActivityLedger.ts",
  "server/storage/db/playtimeWorldProgress.ts",
  "server/storage/memory/playtimeWorldProgress.ts",
  "server/routes/registerPlaytimeWorldStateRoutes.ts",
  "client/src/components/learn-and-play/CollectionsPanel.tsx",
  "client/src/components/learn-and-play/CustomizationPanel.tsx",
];

/**
 * Most banned terms are distinctive enough to match anywhere, including inside camelCase —
 * `streakCount` is still a streak. `xp` and `combo` need care, because real words contain them
 * (`export`, `experience`, `combobox`), so they get explicit regexes instead.
 *
 * Note what is deliberately NOT banned: bare `rank`. This codebase has a long-standing per-child
 * ability rank (RankLabel: Explorer, Builder, …) that is nothing like a leaderboard, and banning
 * the word would fight an existing concept rather than the prohibited mechanic. `leaderboard`
 * covers the actual prohibition.
 */
const RULES = [
  // `xp` alone or starting an identifier: xp, XP, xp_total, xpGain — but not export/experience.
  { regex: /(^|[^A-Za-z0-9_])[Xx][Pp](?![a-z])/, label: "XP" },
  // `XP` arriving at a camelCase boundary: totalXP, earnedXp, gainXP.
  { regex: /[a-z0-9][Xx][Pp](?![a-z])/, label: "XP" },
  { regex: /combo(?!box)/i, label: "combo" },
  { regex: /experience[_]?points/i, label: "experience points" },
  { regex: /streak/i, label: "streak" },
  { regex: /leaderboard/i, label: "leaderboard" },
  { regex: /loot[_]?box/i, label: "loot box" },
  { regex: /random[_]?reward/i, label: "random reward" },
  { regex: /reward[_]?chain/i, label: "reward chain" },
  { regex: /multiplier/i, label: "multiplier" },
  { regex: /engagement[_]?score/i, label: "inferred engagement" },
  { regex: /emotion[_]?estimate/i, label: "inferred emotion" },
  { regex: /(inferred|predict)[_]?preference/i, label: "inferred preference" },
];

/** Replaces comment bodies with spaces so line and column numbers stay truthful. */
export function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, keep) => keep + " ".repeat(m.length - keep.length));
}

export function findViolations(source) {
  const stripped = stripComments(source);
  const found = [];
  stripped.split("\n").forEach((line, i) => {
    for (const rule of RULES) {
      if (rule.regex.test(line)) {
        found.push({ line: i + 1, label: rule.label, text: line.trim().slice(0, 120) });
      }
    }
  });
  return found;
}

function main() {
  let failed = false;
  let checked = 0;

  for (const relativePath of SEARCH_PATHS) {
    const fullPath = join(ROOT, relativePath);
    if (!existsSync(fullPath)) {
      // Never skip silently: a moved file would quietly retire the wall.
      console.error(`ci-playtime-no-reward-mechanics FAIL: expected file is missing: ${relativePath}`);
      console.error("  (if it moved, update SEARCH_PATHS rather than letting the check lapse)");
      failed = true;
      continue;
    }
    checked += 1;

    for (const violation of findViolations(readFileSync(fullPath, "utf8"))) {
      console.error(
        `ci-playtime-no-reward-mechanics FAIL: ${relativePath}:${violation.line} uses a prohibited mechanic (${violation.label})`,
      );
      console.error(`    ${violation.text}`);
      failed = true;
    }
  }

  if (failed) {
    console.error("");
    console.error(
      "AU-PLAY-05 forbids XP, streaks, leaderboards, loot boxes, reward chains, and any reward",
    );
    console.error("derived from inferred emotion, engagement or preference.");
    process.exit(1);
  }

  console.log(`ci-playtime-no-reward-mechanics: clean (${checked} files, no prohibited mechanics)`);
}

if (process.argv[1] && process.argv[1].endsWith("ci-playtime-no-reward-mechanics.mjs")) {
  main();
}
