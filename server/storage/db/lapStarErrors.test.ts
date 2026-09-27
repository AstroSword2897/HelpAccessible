/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { LapStarBalanceError, classifyLapStarQueryError } from "./lapStarErrors";

describe("classifyLapStarQueryError", () => {
  it("maps Postgres 42P01 / missing relation to ledger_missing", () => {
    const err = Object.assign(new Error('relation "lap_star_ledger" does not exist'), {
      code: "42P01",
    });
    const classified = classifyLapStarQueryError(err);
    expect(classified).toBeInstanceOf(LapStarBalanceError);
    expect(classified.kind).toBe("ledger_missing");
    expect(classified.pgCode).toBe("42P01");
  });

  it("maps missing-relation message without pg code", () => {
    const classified = classifyLapStarQueryError(
      new Error("relation lap_star_ledger does not exist"),
    );
    expect(classified.kind).toBe("ledger_missing");
  });

  it("maps unconfigured database", () => {
    const classified = classifyLapStarQueryError(new Error("Database is not configured"));
    expect(classified.kind).toBe("db_not_configured");
  });

  it("maps other errors to query_failed", () => {
    const err = Object.assign(new Error("connection reset"), { code: "ECONNRESET" });
    const classified = classifyLapStarQueryError(err);
    expect(classified.kind).toBe("query_failed");
    expect(classified.pgCode).toBe("ECONNRESET");
  });

  it("passes through LapStarBalanceError unchanged", () => {
    const original = new LapStarBalanceError("ledger_missing", "already classified", "42P01");
    expect(classifyLapStarQueryError(original)).toBe(original);
  });
});
