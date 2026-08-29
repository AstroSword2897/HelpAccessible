import { afterEach, describe, expect, it } from "vitest";
import { SessionStoreUnavailableError } from "../src/session/types";
import { redisSessionKey, verifyRedisSession } from "../src/session/verifyRedis";

describe("verifyRedisSession", () => {
  afterEach(() => {
    delete process.env.REDIS_PREFIX;
  });

  class MockRedis {
    kv = new Map<string, string>();
    failGet = false;
    async get(key: string) {
      if (this.failGet) throw new Error("redis get failed");
      return this.kv.get(key) ?? null;
    }
    async del(key: string) {
      this.kv.delete(key);
      return 1;
    }
  }

  it("returns claims for a live Redis record and does not require a DB row", async () => {
    const mock = new MockRedis();
    const token = "live-token";
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    mock.kv.set(
      redisSessionKey(token),
      JSON.stringify({
        user: { id: 42, email: "redis@example.com", name: "Redis User", role: "caregiver" },
        expiresAt,
        createdAt: new Date().toISOString(),
      }),
    );
    const session = await verifyRedisSession(mock as never, token);
    expect(session).toEqual({ userId: 42, email: "redis@example.com", role: "caregiver" });
  });

  it("returns null for missing, expired, and corrupt payloads and deletes the key", async () => {
    const mock = new MockRedis();
    expect(await verifyRedisSession(mock as never, "nope")).toBeNull();

    const expiredToken = "expired";
    mock.kv.set(
      redisSessionKey(expiredToken),
      JSON.stringify({
        user: { id: 1, email: "e@example.com", name: "E" },
        expiresAt: new Date(Date.now() - 1000).toISOString(),
        createdAt: new Date().toISOString(),
      }),
    );
    expect(await verifyRedisSession(mock as never, expiredToken)).toBeNull();
    expect(mock.kv.has(redisSessionKey(expiredToken))).toBe(false);

    const corruptToken = "corrupt";
    mock.kv.set(redisSessionKey(corruptToken), "{not-json");
    expect(await verifyRedisSession(mock as never, corruptToken)).toBeNull();
    expect(mock.kv.has(redisSessionKey(corruptToken))).toBe(false);
  });

  it("throws SessionStoreUnavailableError when Redis GET fails", async () => {
    const mock = new MockRedis();
    mock.failGet = true;
    await expect(verifyRedisSession(mock as never, "tok")).rejects.toBeInstanceOf(SessionStoreUnavailableError);
  });
});
