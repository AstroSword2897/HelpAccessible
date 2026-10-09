import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createSessionLookup } from "../src/session/lookup";
import { SessionStoreUnavailableError } from "../src/session/types";
import { redisSessionKey } from "../src/session/verifyRedis";

const token = () => randomBytes(32).toString("hex");

describe("createSessionLookup (TEST-7)", () => {
  it("fails closed when Redis is chosen but no client exists", async () => {
    const lookup = createSessionLookup({ useRedis: true, redis: null });
    await expect(lookup(token())).rejects.toBeInstanceOf(SessionStoreUnavailableError);
  });

  it("reads the session key from the Redis client it was given", async () => {
    const get = vi.fn(async () => null);
    const lookup = createSessionLookup({ useRedis: true, redis: { get } as never });
    const raw = token();

    await expect(lookup(raw)).resolves.toBeNull();
    expect(get).toHaveBeenCalledWith(redisSessionKey(raw));
  });

  it("fails closed when neither Redis nor a database is configured", async () => {
    // The test environment sets no DATABASE_URL, so the database path is unavailable.
    const lookup = createSessionLookup({ useRedis: false });
    await expect(lookup(token())).rejects.toBeInstanceOf(SessionStoreUnavailableError);
  });
});
