/** @vitest-environment node */
/** Plan 0.1: a walled BLM path may change only under an owner-approved exception for the current rule-set version. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = join(__dirname, "blm-wall-exceptions.mjs");
const dir = mkdtempSync(join(tmpdir(), "blm-wall-"));
const versionFile = join(dir, "rulesetVersion.ts");
writeFileSync(versionFile, 'export const RULESET_VERSION = "blm-ruleset-2";\n');

function allowed(exceptions: unknown): { code: number; paths: string[] } {
  const file = join(dir, `exceptions-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(file, typeof exceptions === "string" ? exceptions : JSON.stringify(exceptions));
  try {
    const out = execFileSync("node", [SCRIPT, file, versionFile], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return { code: 0, paths: out.split("\n").filter(Boolean) };
  } catch (err) {
    return { code: (err as { status: number }).status, paths: [] };
  }
}

const entry = (over: Record<string, unknown> = {}) => ({
  ticket: "C-2",
  rulesetVersion: "blm-ruleset-2",
  approvedBy: "Owner",
  paths: ["shared/behavior/engine/pipeline.ts"],
  ...over,
});

describe("blm-wall-exceptions (plan 0.1)", () => {
  it("allows the listed paths of an approved entry for the current rule-set version", () => {
    expect(allowed({ version: 1, exceptions: [entry()] })).toEqual({ code: 0, paths: ["shared/behavior/engine/pipeline.ts"] });
  });

  it("allows nothing for an entry the owner has not approved", () => {
    expect(allowed({ version: 1, exceptions: [entry({ approvedBy: "" })] }).paths).toEqual([]);
  });

  it("allows nothing for an entry from an older rule-set version", () => {
    expect(allowed({ version: 1, exceptions: [entry({ rulesetVersion: "blm-ruleset-1" })] }).paths).toEqual([]);
  });

  it("allows only the paths listed, not their neighbours", () => {
    expect(allowed({ version: 1, exceptions: [entry()] }).paths).not.toContain("shared/behavior/engine/scorePatterns.ts");
  });

  it.each(["{not json", JSON.stringify({ version: 2, exceptions: [] }), JSON.stringify({ version: 1, exceptions: [{ ticket: "x" }] })])(
    "fails (allowing nothing) on a malformed file: %s",
    (bad) => {
      expect(allowed(bad)).toEqual({ code: 1, paths: [] });
    },
  );
});
