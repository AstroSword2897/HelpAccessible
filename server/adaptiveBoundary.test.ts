import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const CLIENT_ROOT = join(process.cwd(), "client", "src");
const CLIENT_FORBIDDEN_IMPORT_PATTERNS = [
  "@shared/adaptive/reducer",
  "@shared/adaptive/policies",
  "@shared/adaptive/landscapes",
  "@shared/adaptive/replay",
  "server/adaptiveEngine",
];
const TABLET_PATH = join(process.cwd(), "client", "src", "pages", "child", "ChildTablet.tsx");
const ADAPTIVE_ROUTES_PATH = join(process.cwd(), "server", "routes", "registerAdaptiveRoutes.ts");
const ROUTES_ORCHESTRATOR_PATH = join(process.cwd(), "server", "routes.ts");
const SERVER_FORBIDDEN_IMPORT_PATTERNS = [
  "@shared/adaptive/reducer",
  "@shared/adaptive/policies",
  "@shared/adaptive/landscapes",
  "@shared/adaptive/replay",
];
const SERVER_FORBIDDEN_BRANCH_KEYS = [
  "communicationAccess",
  "regulationStability",
  "transitionReadiness",
  "sessionDemand",
  "sensoryLoad.",
];

function walkFiles(directory: string): string[] {
  const entries = readdirSync(directory);
  return entries.flatMap((entry) => {
    const absolute = join(directory, entry);
    const stats = statSync(absolute);
    if (stats.isDirectory()) return walkFiles(absolute);
    if (!absolute.endsWith(".ts") && !absolute.endsWith(".tsx")) return [];
    return [absolute];
  });
}

describe("adaptive boundary enforcement", () => {
  it("prevents client modules from importing adaptive decision internals", () => {
    const violations: string[] = [];

    for (const file of walkFiles(CLIENT_ROOT)) {
      const contents = readFileSync(file, "utf8");
      for (const pattern of CLIENT_FORBIDDEN_IMPORT_PATTERNS) {
        if (contents.includes(pattern)) {
          violations.push(`${file} -> ${pattern}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("keeps the tablet page on the derived UI contract only", () => {
    const contents = readFileSync(TABLET_PATH, "utf8");

    expect(contents.includes("useAdaptiveState(")).toBe(false);
    expect(contents.includes(".snapshot")).toBe(false);
    expect(contents.includes(".audit")).toBe(false);
    expect(contents.includes("useAdaptiveUiContract(")).toBe(true);
  });

  it("prevents server routes from importing adaptive internals directly", () => {
    const adaptiveRoutes = readFileSync(ADAPTIVE_ROUTES_PATH, "utf8");
    const orchestrator = readFileSync(ROUTES_ORCHESTRATOR_PATH, "utf8");

    const importViolations = SERVER_FORBIDDEN_IMPORT_PATTERNS.filter(
      (pattern) => adaptiveRoutes.includes(pattern) || orchestrator.includes(pattern),
    );
    expect(importViolations).toEqual([]);
    expect(
      adaptiveRoutes.includes("../adaptiveEngine") || adaptiveRoutes.includes('"../adaptiveEngine"'),
    ).toBe(true);
  });

  it("keeps adaptive branching out of routes", () => {
    const adaptiveRoutes = readFileSync(ADAPTIVE_ROUTES_PATH, "utf8");
    const orchestrator = readFileSync(ROUTES_ORCHESTRATOR_PATH, "utf8");
    const branchViolations = SERVER_FORBIDDEN_BRANCH_KEYS.filter(
      (key) => adaptiveRoutes.includes(key) || orchestrator.includes(key),
    );

    expect(branchViolations).toEqual([]);
  });
});