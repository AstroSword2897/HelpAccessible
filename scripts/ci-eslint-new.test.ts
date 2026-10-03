import { describe, expect, it } from "vitest";
import { findLintRegressions } from "./ci-eslint-new.mjs";

const counts = (entries: Array<[string, number]>) => new Map(entries);

describe("findLintRegressions (fail-on-new ESLint errors)", () => {
  it("passes when no changed file gained errors", () => {
    expect(findLintRegressions(counts([["a.ts", 3]]), counts([["a.ts", 3]]), ["a.ts"])).toEqual([]);
  });

  it("passes when a changed file lost errors (cleanup is never punished)", () => {
    expect(findLintRegressions(counts([["a.ts", 3]]), counts([["a.ts", 1]]), ["a.ts"])).toEqual([]);
  });

  it("fails when a changed file gained errors, reporting base and head counts", () => {
    expect(findLintRegressions(counts([["a.ts", 1]]), counts([["a.ts", 2]]), ["a.ts"])).toEqual([
      { file: "a.ts", base: 1, head: 2 },
    ]);
  });

  it("fails when a new file has any error", () => {
    expect(findLintRegressions(counts([]), counts([["new.ts", 1]]), ["new.ts"])).toEqual([
      { file: "new.ts", base: 0, head: 1 },
    ]);
  });

  it("passes for a new file with zero errors, and ignores files that weren't changed", () => {
    expect(
      findLintRegressions(counts([["old.ts", 0]]), counts([["new.ts", 0], ["old.ts", 9]]), ["new.ts"]),
    ).toEqual([]);
  });

  it("treats a changed file missing from the head counts (deleted) as no regression", () => {
    expect(findLintRegressions(counts([["gone.ts", 4]]), counts([]), ["gone.ts"])).toEqual([]);
  });
});
