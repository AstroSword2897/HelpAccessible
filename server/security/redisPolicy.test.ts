import { afterEach, describe, expect, it } from "vitest";
import { assertRedisPolicy } from "./redisPolicy";

describe("redis production policy", () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAuxel = process.env.AUXEL_ENV;
  const prevRedis = process.env.REDIS_URL;

  afterEach(() => {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevAuxel === undefined) delete process.env.AUXEL_ENV;
    else process.env.AUXEL_ENV = prevAuxel;
    if (prevRedis === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = prevRedis;
  });

  it("assertRedisPolicy throws in production without REDIS_URL", () => {
    process.env.NODE_ENV = "production";
    delete process.env.AUXEL_ENV;
    delete process.env.REDIS_URL;
    expect(() => assertRedisPolicy()).toThrow(/REDIS_URL is required/);
  });

  it("assertRedisPolicy passes in production with REDIS_URL", () => {
    process.env.NODE_ENV = "production";
    process.env.REDIS_URL = "redis://127.0.0.1:6379";
    expect(() => assertRedisPolicy()).not.toThrow();
  });

  it("assertRedisPolicy no-ops in development without REDIS_URL", () => {
    process.env.NODE_ENV = "development";
    delete process.env.REDIS_URL;
    expect(() => assertRedisPolicy()).not.toThrow();
  });
});
