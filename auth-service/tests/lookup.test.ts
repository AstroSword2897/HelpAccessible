import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

// db.ts reads DATABASE_URL when it is imported, so clearing the env inside a test is too late.
// Mock it as unconfigured: these tests must not depend on whether the shell (or the integration
// test setup) points DATABASE_URL at a working database.
vi.mock("../src/db", () => ({ isDatabaseConfigured: false, pool: null }));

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
    // The database module is mocked as unconfigured above, so the database path is unavailable.
    const lookup = createSessionLookup({ useRedis: false });
    await expect(lookup(token())).rejects.toBeInstanceOf(SessionStoreUnavailableError);
  });
});
