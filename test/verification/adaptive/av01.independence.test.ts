/**
 * AV-01 §2.2: the reference calculators import no production code, only types, so they can't inherit its mistakes.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DIR = path.dirname(new URL(import.meta.url).pathname);
const REFERENCES = ["referenceReducer.ts", "referenceBaseline.ts", "cases.ts"];

function importLines(file: string): string[] {
  return readFileSync(path.join(DIR, file), "utf8")
    .split("\n")
    .filter((line) => /^\s*import\b/.test(line));
}

describe("AV-01 reference independence", () => {
  it.each(REFERENCES)("%s imports only types from outside its own folder", (file) => {
    const lines = importLines(file);
    expect(lines.length).toBeGreaterThan(0);
    const valueImports = lines.filter((line) => !/^\s*import\s+type\b/.test(line) && !/from\s+["']\.\//.test(line));
    expect(valueImports, `${file} must not import production values`).toEqual([]);
  });
});
