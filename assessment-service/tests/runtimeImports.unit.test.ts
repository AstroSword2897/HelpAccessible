/**
 * The service image installs production dependencies only, and drizzle-orm is a dev dependency here.
 * `@shared/assessmentSchema` defines the database tables (drizzle-orm/pg-core), so the service may import it for
 * types only. Runtime validation comes from drizzle-free modules such as `@shared/assessment/itemResponses`.
 * Without this, the image starts and then crashes with ERR_MODULE_NOT_FOUND for drizzle-orm.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|mts)$/.test(name) ? [path] : [];
  });
}

/** Value imports (not `import type`) of the drizzle-backed shared schema. */
export function runtimeSchemaImports(source: string): string[] {
  const statements = source.match(/^import\s[^;]*?from\s+["']@shared\/assessmentSchema["'];?/gms) ?? [];
  return statements.filter((s) => !/^import\s+type\s/.test(s));
}

describe("assessment-service runtime imports", () => {
  it("tells a value import from a type-only import", () => {
    expect(runtimeSchemaImports(`import { x } from "@shared/assessmentSchema";`)).toHaveLength(1);
    expect(runtimeSchemaImports(`import type { X } from "@shared/assessmentSchema";`)).toHaveLength(0);
    expect(runtimeSchemaImports(`let y: import("@shared/assessmentSchema").X;`)).toHaveLength(0);
  });

  it("no source file imports @shared/assessmentSchema at runtime", () => {
    const offenders = sourceFiles(SRC).filter(
      (file) => runtimeSchemaImports(readFileSync(file, "utf8")).length > 0,
    );
    expect(offenders.map((file) => relative(SRC, file))).toEqual([]);
  });
});
