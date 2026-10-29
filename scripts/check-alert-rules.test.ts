/** @vitest-environment node */
/**
 * 3.6 (V1 plan Part 3): every alert says how long it must hold (`for:`), names a severity, and links its
 * runbook section, and that section exists in deploy/runbooks/alerts.md. An alert that pages someone with no
 * runbook, or a link to a section that was renamed, fails here instead of during an incident.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const ROOT = path.resolve(__dirname, "..");
const RULES = path.join(ROOT, "deploy/observability/prometheus-rules.yml");
const RUNBOOK = path.join(ROOT, "deploy/runbooks/alerts.md");
const RUNBOOK_BASE = "https://github.com/AstroSword2897/HelpAccessible/blob/main/deploy/runbooks/alerts.md#";
const SEVERITIES = new Set(["warning", "critical"]);

type Rule = { alert?: string; record?: string; for?: string; labels?: Record<string, string>; annotations?: Record<string, string> };

function alerts(): Rule[] {
  const doc = parse(readFileSync(RULES, "utf8")) as { groups: { rules: Rule[] }[] };
  return doc.groups.flatMap((g) => g.rules).filter((r) => r.alert);
}

/** Markdown heading anchors as GitHub builds them for the plain lower-case headings used in the runbook. */
function runbookAnchors(): Set<string> {
  const anchors = new Set<string>();
  for (const line of readFileSync(RUNBOOK, "utf8").split("\n")) {
    const m = /^#{2,3} (.+)$/.exec(line.trim());
    if (m) anchors.add(m[1].trim().toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-"));
  }
  return anchors;
}

describe("alert rules carry for:, severity and a runbook section (3.6)", () => {
  const rules = alerts();
  const anchors = runbookAnchors();

  it("finds the alerts (guards against parsing nothing)", () => {
    expect(rules.length).toBeGreaterThanOrEqual(52);
  });

  it.each(rules.map((r) => [r.alert!, r] as const))("%s", (_name, rule) => {
    expect(rule.for, "for:").toMatch(/^\d+[smh]$/);
    expect(SEVERITIES.has(rule.labels?.severity ?? ""), `severity ${rule.labels?.severity}`).toBe(true);
    const url = rule.annotations?.runbook_url ?? "";
    expect(url).toBe(`${RUNBOOK_BASE}${rule.alert!.toLowerCase()}`);
    expect(anchors.has(rule.alert!.toLowerCase()), `runbook section "## ${rule.alert!.toLowerCase()}"`).toBe(true);
  });

  it("alert names are unique, so each runbook section belongs to one alert", () => {
    const names = rules.map((r) => r.alert!);
    expect(new Set(names).size).toBe(names.length);
  });
});
