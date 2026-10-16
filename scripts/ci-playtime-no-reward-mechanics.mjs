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
 *   points / currency                a score or a spendable count; finds are not priced
 *   trial result fields              .correct, finalHelpLevel, latency, error-correction and prompt
 *                                    counts: what is found never depends on how the trial went
 *   engagement / emotion inference   nothing may be awarded from inferred state
 *   preference inference             customization is chosen, never guessed from gameplay
 *
 * Implemented in JS rather than grep on purpose: the patterns need real word boundaries
 * (`export` and `experience` both contain "xp"), and `\b` is not portable across the greps
 * this repo runs on — an earlier bash version of this check silently passed a real violation.
 *
 * Comments are stripped before scanning, so a comment explaining a rule ("never a streak") does
 * not trip it; only code does. String and template literals are read as code, and a // or /*
 * inside one is not a comment (an earlier regex stripper erased the rest of such a line).
 * Regex literals aren't recognised; a // inside one would hide the rest of its line.
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export const SEARCH_PATHS = [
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
  // `xp` alone or starting a word: xp, XP, xpGain, and after an underscore (total_xp, MY_XP) —
  // but not export/experience/exp, where a letter comes before it.
  { regex: /(^|[^A-Za-z0-9])[Xx][Pp](?![a-z])/, label: "XP" },
  // `XP` arriving at a camelCase boundary: totalXP, earnedXp, gainXP. The capital is required, so
  // a plain `exp` (a JWT claim, an exponent) is not an XP.
  { regex: /[a-z0-9](?:XP|Xp)(?![a-z])/, label: "XP" },
  // A score or a spendable count. `points` as a whole word or at a camelCase boundary (totalPoints),
  // so endpoints / mountPoint / pointerEvents are left alone.
  { regex: /(^|[^A-Za-z0-9])[Pp]oints(?![a-z])|[a-z0-9]Points(?![a-z])/, label: "points" },
  // `currency` at the start of a word, but not inside `concurrency`.
  { regex: /(^|[^A-Za-z0-9])[Cc]urrency|[a-z0-9]Currency|(^|[^A-Za-z0-9])CURRENCY/, label: "currency" },
  // Progression is decided by which item was found, never by how the trial went. Naming a trial's
  // result fields here is the coupling, whatever the name of the variable that carries them.
  {
    regex: /\.(?:correct|isCorrect)\b|\b(?:finalHelpLevel|firstResponseLatencyMs|errorCorrectionCount|promptStepCount)\b/,
    label: "trial result",
  },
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

/**
 * Replaces comment bodies with spaces so line and column numbers stay truthful. Walks the source
 * once, tracking whether it is inside a string ('...', "...", `...`), so a comment marker inside
 * a string is left alone. String contents are kept: a banned name in a string is still flagged.
 */
export function stripComments(source) {
  let out = "";
  let i = 0;
  // null = code; "'" / '"' / "`" = inside that kind of string. A "${" inside a template switches
  // back to code, so its comments are comments; `expressions` remembers each open "${" and how many
  // braces deep the code inside it is, so the matching "}" returns to the template.
  let quote = null;
  const expressions = [];
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (quote === "`" && ch === "$" && next === "{") {
        out += next;
        expressions.push({ depth: 0 });
        quote = null;
        i += 2;
        continue;
      }
      if (ch === quote || (ch === "\n" && quote !== "`")) quote = null;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop;
      continue;
    }
    const open = expressions[expressions.length - 1];
    if (open && ch === "{") open.depth += 1;
    if (open && ch === "}") {
      if (open.depth === 0) {
        expressions.pop();
        quote = "`";
      } else {
        open.depth -= 1;
      }
    }
    if (ch === "'" || ch === '"' || ch === "`") quote = ch;
    out += ch;
    i += 1;
  }
  return out;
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

/** Scans the listed files. A missing file is reported, never skipped. */
export function scanRepository(paths = SEARCH_PATHS) {
  const missing = [];
  const violations = [];
  let checked = 0;
  for (const relativePath of paths) {
    const fullPath = join(ROOT, relativePath);
    if (!existsSync(fullPath)) {
      missing.push(relativePath);
      continue;
    }
    checked += 1;
    for (const violation of findViolations(readFileSync(fullPath, "utf8"))) {
      violations.push({ path: relativePath, ...violation });
    }
  }
  return { checked, missing, violations };
}

function main() {
  const { checked, missing, violations } = scanRepository();

  for (const relativePath of missing) {
    // Never skip silently: a moved file would quietly retire the wall.
    console.error(`ci-playtime-no-reward-mechanics FAIL: expected file is missing: ${relativePath}`);
    console.error("  (if it moved, update SEARCH_PATHS rather than letting the check lapse)");
  }
  for (const violation of violations) {
    console.error(
      `ci-playtime-no-reward-mechanics FAIL: ${violation.path}:${violation.line} uses a prohibited mechanic (${violation.label})`,
    );
    console.error(`    ${violation.text}`);
  }

  if (missing.length > 0 || violations.length > 0) {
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
