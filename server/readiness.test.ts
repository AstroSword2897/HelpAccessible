/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { evaluateReadiness, markDraining, resetDrainingForTests } from "./readiness";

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
    expect(result.checks.redis).toBe("fail");
  });

  it("fails production without REDIS_URL even when postgres is ok", async () => {
    const result = await evaluateReadiness({
      databaseConfigured: true,
      checkDatabase: async () => true,
      redisUrl: "",
      isProduction: true,
    });
    expect(result.status).toBe("fail");
    expect(result.checks.postgres).toBe("ok");
    expect(result.checks.redis).toBe("fail");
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

  it("answers draining (fail) once shutdown has started, whatever the dependency checks say (MI-4)", async () => {
    markDraining();
    try {
      const result = await evaluateReadiness({
        databaseConfigured: true,
        checkDatabase: async () => true,
        redisUrl: "redis://ok",
        pingRedis: async () => true,
        isProduction: true,
      });
      expect(result).toEqual({ status: "draining", checks: { postgres: "skipped", redis: "skipped" } });
    } finally {
      resetDrainingForTests();
    }
  });
});
