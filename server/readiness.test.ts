/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { evaluateReadiness } from "./readiness";

describe("evaluateReadiness", () => {
  it("skips postgres and redis when neither is configured (non-prod)", async () => {
    const result = await evaluateReadiness({
      databaseConfigured: false,
      redisUrl: "",
      isProduction: false,
    });
    expect(result).toEqual({
      status: "ok",
      checks: { postgres: "skipped", redis: "skipped" },
    });
  });

  it("fails production without a database", async () => {
    const result = await evaluateReadiness({
      databaseConfigured: false,
      redisUrl: "",
      isProduction: true,
    });
    expect(result.status).toBe("fail");
    expect(result.checks.postgres).toBe("fail");
  });

  it("fails when postgres ping fails", async () => {
    const result = await evaluateReadiness({
      databaseConfigured: true,
      checkDatabase: async () => false,
      redisUrl: "",
      isProduction: true,
    });
    expect(result.status).toBe("fail");
    expect(result.checks.postgres).toBe("fail");
  });

  it("fails when Redis is configured but unreachable", async () => {
    const result = await evaluateReadiness({
      databaseConfigured: true,
      checkDatabase: async () => true,
      redisUrl: "redis://127.0.0.1:1",
      pingRedis: async () => false,
      isProduction: false,
    });
    expect(result.status).toBe("fail");
    expect(result.checks.redis).toBe("fail");
  });
});
