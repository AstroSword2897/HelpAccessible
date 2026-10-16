/** @vitest-environment node */
/**
 * S3-1 §8: the release manifest reports what the code does only if every registered feature is read
 * through the registry, and nothing reads a registered variable around it.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";
import { RELEASE_FEATURES } from "./featureRegistry";

const ROOT = join(__dirname, "..");
const SCANNED = ["server", "client/src", "shared"];
const REGISTRY_FILES = new Set(["shared/featureRegistry.ts", "shared/releaseManifest.ts"]);

function appFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "node_modules" ? [] : appFiles(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

/** Test files and test helpers may set flags; only app code is checked. */
const isAppCode = (path: string) => !/\.test\.tsx?$|TestHarness\.ts$|\/test\//.test(path) && !REGISTRY_FILES.has(path);

const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

const sources = SCANNED.flatMap((dir) => appFiles(join(ROOT, dir)))
  .map((full) => relative(ROOT, full))
  .filter(isAppCode)
  .map((path) => ({ path, code: withoutComments(readFileSync(join(ROOT, path), "utf8")) }));

describe("every release-controlled feature is read through the registry (S3-1 §8)", () => {
  it.each(RELEASE_FEATURES.map((f) => f.id))("%s is read with isFeatureEnabled or resolveFeature", (id) => {
    const call = new RegExp(`\\b(isFeatureEnabled|resolveFeature)\\(\\s*["']${id}["']`);
    expect(sources.filter((s) => call.test(s.code)).map((s) => s.path)).not.toEqual([]);
  });

  it.each(RELEASE_FEATURES.flatMap((f) => [f.serverEnv, f.clientEnv].filter((v): v is string => Boolean(v))))(
    "no app code reads %s directly",
    (variable) => {
      // A read: env.X, env["X"], or "X" handed to another reader. A type's field name is not a read.
      const name = new RegExp(`(\\.|["'\`])${variable}\\b`);
      expect(sources.filter((s) => name.test(s.code)).map((s) => s.path)).toEqual([]);
    },
  );
});
