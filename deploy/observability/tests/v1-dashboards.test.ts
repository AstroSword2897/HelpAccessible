/** @vitest-environment node */
/**
 * 3.5 (V1 plan Part 3): the V1 dashboards show missing data as "No data", never as zero failures. A query that
 * turns an absent series into 0 (`or vector(0)`) would show a dead pipeline as a healthy one.
 * Query names and labels are checked separately by scripts/ci-dashboard-queries.mjs.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DIR = path.resolve(__dirname, "../grafana/provisioning/dashboards/json");
const V1_DASHBOARDS = ["auxel-release-control", "auxel-talk-reliability", "auxel-data-integrity", "auxel-security-infra"];

type Panel = { title: string; type: string; targets?: { expr: string }[]; fieldConfig?: { defaults?: { noValue?: string } } };

describe.each(V1_DASHBOARDS)("%s (3.5)", (uid) => {
  const dashboard = JSON.parse(readFileSync(path.join(DIR, `${uid}.json`), "utf8")) as { uid: string; panels: Panel[] };
  const queried = dashboard.panels.filter((p) => p.targets?.length);

  it("is provisioned under its uid and has query panels", () => {
    expect(dashboard.uid).toBe(uid);
    expect(queried.length).toBeGreaterThan(0);
  });

  it.each(queried.map((p) => [p.title, p] as const))("%s: shows 'No data' and never fills a gap with 0", (_title, panel) => {
    expect(panel.fieldConfig?.defaults?.noValue).toBe("No data");
    for (const t of panel.targets!) expect(t.expr).not.toMatch(/vector\(\s*0\s*\)/);
  });
});
