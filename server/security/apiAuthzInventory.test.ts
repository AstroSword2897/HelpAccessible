/** @vitest-environment node */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  renderApiAuthzInventoryMarkdown,
  scanApiAuthzInventory,
} from "./apiAuthzInventory";

describe("API AuthZ inventory", () => {
  it("fails on mutating /api or /internal handlers without requireAuth or a documented exception", () => {
    const report = scanApiAuthzInventory(new Date("2026-09-20T00:00:00.000Z"));
    expect(
      report.undocumentedMutatingGaps.map((e) => `${e.method} ${e.path} ${e.file}`),
    ).toEqual([]);
  });

  it("includes the AAC proxy mount and requires session AuthZ on it", () => {
    const report = scanApiAuthzInventory();
    const aac = report.entries.filter((e) => e.path === "/api/aac");
    expect(aac.length).toBeGreaterThanOrEqual(1);
    expect(aac.every((e) => e.requireAuth)).toBe(true);
    expect(aac.every((e) => e.childCheck === "assertChildAccess")).toBe(true);
  });

  it("committed markdown matches the scanner (regenerate with npm run inventory:api-authz)", () => {
    const committed = readFileSync(join(process.cwd(), "docs/audit/API_AUTHZ_INVENTORY.md"), "utf8");
    const report = scanApiAuthzInventory();
    expect(committed).toBe(renderApiAuthzInventoryMarkdown(report));
  });

  it("Caddyfiles send /api/aac through Node instead of :4002", () => {
    const host = readFileSync(join(process.cwd(), "deploy/caddy/Caddyfile.host"), "utf8");
    const docker = readFileSync(join(process.cwd(), "deploy/caddy/Caddyfile"), "utf8");
    expect(host).not.toMatch(/handle\s+\/api\/aac/);
    expect(docker).not.toMatch(/handle\s+\/api\/aac/);
    expect(host).toMatch(/registerAacProxyRoutes|session AuthZ|must not reverse_proxy \/api\/aac/i);
    expect(docker).toMatch(/registerAacProxyRoutes|session AuthZ|must not reverse_proxy \/api\/aac/i);
  });
});
