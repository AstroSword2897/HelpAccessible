import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ dbConfigured: false, dbOk: true, redisOk: true }));
vi.mock("../src/db", () => ({
  get isDatabaseConfigured() {
    return state.dbConfigured;
  },
  pingDatabase: async () => state.dbOk,
}));
vi.mock("../src/redis", () => ({ pingRedis: async () => state.redisOk }));

import { readyHandler } from "../src/routes/health";

function call() {
  const res = { statusCode: 0, body: undefined as unknown };
  const response = {
    status(code: number) {
      res.statusCode = code;
      return response;
    },
    json(body: unknown) {
      res.body = body;
    },
  };
  return readyHandler({} as never, response as never).then(() => res);
}

describe("auth-service /ready (TEST-7)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    Object.assign(state, { dbConfigured: false, dbOk: true, redisOk: true });
  });

  it("is ready when configured Redis answers, and 503 when it doesn't", async () => {
    vi.stubEnv("REDIS_URL", "redis://example.invalid:6379");
    expect(await call()).toEqual({ statusCode: 200, body: { status: "ok", redis: true } });
    state.redisOk = false;
    expect(await call()).toEqual({ statusCode: 503, body: { status: "not_ready", redis: false } });
  });

  it("falls back to the database when Redis isn't configured", async () => {
    vi.stubEnv("REDIS_URL", "");
    state.dbConfigured = true;
    expect(await call()).toEqual({ statusCode: 200, body: { status: "ok", database: true } });
    state.dbOk = false;
    expect(await call()).toEqual({ statusCode: 503, body: { status: "not_ready", database: false } });
  });

  it("is not ready when Redis is configured but down, even if the database is healthy", async () => {
    // Session lookup still chooses Redis when REDIS_URL is set, so a healthy database can't make it ready.
    vi.stubEnv("REDIS_URL", "redis://example.invalid:6379");
    Object.assign(state, { dbConfigured: true, dbOk: true, redisOk: false });
    expect(await call()).toEqual({ statusCode: 503, body: { status: "not_ready", redis: false } });
  });

  it("is not ready with no session store at all", async () => {
    vi.stubEnv("REDIS_URL", "");
    expect(await call()).toEqual({ statusCode: 503, body: { status: "not_ready", reason: "no_session_store" } });
  });
});
