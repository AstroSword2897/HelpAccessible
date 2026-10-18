/**
 * Plan 2.2: the clinician's rule-effectiveness report (docs/behavior/RULE_EFFECTIVENESS.md), as markdown on stdout.
 * Run with operator database access (DATABASE_URL). It prints only what the operator route releases: small
 * cells withheld, no ids. It is never written into the repository.
 *
 * Usage: npx tsx scripts/rule-effectiveness-report.ts > report.md
 */
import { fileURLToPath } from "node:url";
import { latestClosedWeek, releaseWeek, type Rates, type ReleasedWeek, type TrailingWindow } from "../shared/behavior/ruleEffectiveness";
import type { RuleEffectivenessFlagRow } from "../shared/schema";
import { currentWindows, inputsSince } from "../server/behavior/ruleEffectivenessJob";
import type { IStorage } from "../server/storage/types";

const pct = (r: number | null | undefined) => (r == null ? "—" : `${Math.round(r * 100)} %`);

function ratesCells(r: Rates | null): string {
  if (!r) return "withheld | withheld | withheld | withheld | withheld";
  return [r.applyRate, r.practisingRate, r.stallRate, r.improvingRate, r.adverseRate].map(pct).join(" | ");
}

function weekLine(w: ReleasedWeek): string {
  const c = w.counts;
  const counts = c ? `${c.recommended} | ${c.applied} | ${c.households}` : "small cell | small cell | small cell";
  return `| ${w.appliedWeek} | ${counts} | ${ratesCells(w.rates)} |`;
}

export function renderReport(
  weeks: ReleasedWeek[],
  windows: TrailingWindow[],
  flags: RuleEffectivenessFlagRow[],
  now: Date,
): string {
  const keys = [...new Set([...weeks, ...windows].map((r) => `${r.rulesetVersion}|${r.ruleId}`))].sort();
  const lines = [
    "# Rule effectiveness report",
    "",
    `Generated ${now.toISOString().slice(0, 10)}. Latest closed week: ${latestClosedWeek(now)}.`,
    "",
    "Outcomes below are **associated with** each rule; they do not show that the rule produced them. Weeks with fewer than 10 applied items",
    "or 5 households, and windows with fewer than 20 mature items or 5 households, are withheld. Definitions:",
    "docs/behavior/RULE_EFFECTIVENESS.md. A flag asks for a clinician's review; nothing changes automatically.",
    "",
  ];
  for (const key of keys) {
    const [version, ruleId] = key.split("|");
    const window = windows.find((w) => w.rulesetVersion === version && w.ruleId === ruleId);
    const keyFlags = flags.filter((f) => f.rulesetVersion === version && f.ruleId === ruleId);
    lines.push(`## ${ruleId} (${version})`, "");
    if (window) {
      lines.push(
        window.eligible
          ? `Trailing 8 closed weeks to ${window.windowEnd}: ${window.applied} applied, ${window.mature} mature, ${window.households} households. Apply ${pct(window.rates?.applyRate)}, practising ${pct(window.rates?.practisingRate)}, stalled ${pct(window.rates?.stallRate)}, improving ${pct(window.rates?.improvingRate)}, adverse ${pct(window.rates?.adverseRate)}.`
          : `Trailing 8 closed weeks to ${window.windowEnd}: too few items or households to report.`,
        "",
      );
    }
    for (const f of keyFlags) {
      lines.push(`- **Flag:** ${f.trigger} (window to ${String(f.windowEnd)}), ${f.status}${f.decision ? `, decision ${f.decision}` : ""}`);
    }
    if (keyFlags.length > 0) lines.push("");
    const rows = weeks.filter((w) => w.rulesetVersion === version && w.ruleId === ruleId);
    if (rows.length > 0) {
      lines.push(
        "| Week | Recommended | Applied | Households | Apply | Practising | Stalled | Improving | Adverse |",
        "|---|---|---|---|---|---|---|---|---|",
        ...rows.map(weekLine),
        "",
      );
    }
  }
  return lines.join("\n");
}

async function main(storage: IStorage) {
  const now = new Date();
  const [weeks, flags, children] = await Promise.all([
    storage.listRuleEffectivenessWeeks(),
    storage.listRuleEffectivenessFlags(),
    storage.listRuleEffectivenessInputs(inputsSince(now)),
  ]);
  process.stdout.write(renderReport(weeks.map(releaseWeek), currentWindows(children, now), flags, now));
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const { storage } = await import("../server/storage");
  main(storage)
    .then(() => process.exit(0))
    .catch((err: unknown) => {
      console.error(`rule-effectiveness-report: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
