import { describe, expect, it } from "vitest";
import { blockingAdvisories, newAdvisories } from "./ci-dependency-audit-new.mjs";

function report(vias: Array<Record<string, unknown> | string>) {
  return JSON.stringify({ auditReportVersion: 2, vulnerabilities: { pkg: { name: "pkg", via: vias } } });
}

const high = { source: 1001, name: "left-pad", title: "Prototype pollution", severity: "high", url: "u1", range: "<2" };
const critical = { source: 1002, name: "evil", title: "RCE", severity: "critical", url: "u2", range: "*" };
const moderate = { source: 1003, name: "meh", title: "ReDoS", severity: "moderate", url: "u3", range: "*" };

describe("ci-dependency-audit-new", () => {
  it("keeps only high and critical advisories", () => {
    const ids = [...blockingAdvisories(report([high, critical, moderate])).keys()];
    expect(ids.sort()).toEqual(["1001", "1002"]);
  });

  it("ignores transitive string references (counted at their source package)", () => {
    expect(blockingAdvisories(report(["left-pad"])).size).toBe(0);
  });

  it("blocks advisories that are new relative to the base", () => {
    const added = newAdvisories(report([high]), report([high, critical]));
    expect(added.map((a: { id: string }) => a.id)).toEqual(["1002"]);
  });

  it("does not block advisories already present on the base (fail-on-new)", () => {
    expect(newAdvisories(report([high, critical]), report([high, critical]))).toEqual([]);
  });

  it("treats a lockfile that did not exist on the base as all-new", () => {
    expect(newAdvisories(null, report([high]))).toHaveLength(1);
  });

  it("fails closed when npm audit returns an error instead of a report", () => {
    expect(() => blockingAdvisories(JSON.stringify({ error: { code: "ENOTFOUND" } }))).toThrow(/did not return a report/);
    expect(() => blockingAdvisories("not json")).toThrow();
  });
});
