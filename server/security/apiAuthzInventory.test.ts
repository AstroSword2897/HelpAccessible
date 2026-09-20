/** @vitest-environment node */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  renderApiAuthzInventoryMarkdown,
  scanApiAuthzInventory,
} from "./apiAuthzInventory";

describe("API AuthZ inventory", () => {
  it("fails on mutating /api or /internal handlers without requireAuth or a documented exception, flagging AAC proxy until 3A.3", () => {
    const report = scanApiAuthzInventory();
    const other = report.undocumentedMutatingGaps.filter((e) => e.path !== "/api/aac");
    expect(other.map((e) => `${e.method} ${e.path} ${e.file}`)).toEqual([]);
    const aac = report.undocumentedMutatingGaps.filter((e) => e.path === "/api/aac");
    expect(aac.length).toBeGreaterThanOrEqual(1);
  });

  it("includes the AAC proxy mount without session AuthZ (input to 3A.3)", () => {
    const report = scanApiAuthzInventory();
    const aac = report.entries.filter((e) => e.path === "/api/aac");
    expect(aac.length).toBeGreaterThanOrEqual(1);
    expect(aac.every((e) => e.requireAuth)).toBe(false);
  });

  it("committed markdown matches the scanner (regenerate with npm run inventory:api-authz)", () => {
    const committed = readFileSync(join(process.cwd(), "docs/audit/API_AUTHZ_INVENTORY.md"), "utf8");
    const report = scanApiAuthzInventory();
    expect(committed).toBe(renderApiAuthzInventoryMarkdown(report));
  });
});
