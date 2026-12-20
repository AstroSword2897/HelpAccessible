// docs/security/DEPENDENCY_AUDIT_2026-12-06.md (drizzle 0.45): drizzle wraps driver errors, so a Postgres code is read
// through the cause chain, never from the top-level error alone.
import { describe, expect, it } from "vitest";
import { DrizzleQueryError } from "drizzle-orm";
import { pgErrorCode } from "./pgErrors";

const pgError = (code: string) => Object.assign(new Error("pg says no"), { code });

describe("pgErrorCode", () => {
  it("reads the code of a raw driver error", () => {
    expect(pgErrorCode(pgError("23505"))).toBe("23505");
  });

  it("reads the code through drizzle's wrapper (0.44+: the driver error is the cause)", () => {
    expect(pgErrorCode(new DrizzleQueryError("insert into users ...", [], pgError("23505")))).toBe("23505");
  });

  it("reads a code nested more than one cause deep", () => {
    const outer = new Error("outer", { cause: new DrizzleQueryError("select 1", [], pgError("40001")) });
    expect(pgErrorCode(outer)).toBe("40001");
  });

  it("ignores codes that are not SQLSTATEs (Node system errors)", () => {
    expect(pgErrorCode(Object.assign(new Error("listen"), { code: "EADDRINUSE" }))).toBeUndefined();
  });

  it("returns undefined when there is no code, and for non-errors", () => {
    expect(pgErrorCode(new Error("plain"))).toBeUndefined();
    expect(pgErrorCode("23505")).toBeUndefined();
    expect(pgErrorCode(null)).toBeUndefined();
  });

  it("stops on a cause cycle", () => {
    const a = new Error("a") as Error & { cause?: unknown };
    a.cause = a;
    expect(pgErrorCode(a)).toBeUndefined();
  });
});
