import { afterEach, describe, expect, it, vi } from "vitest";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  vi.resetModules();
  vi.restoreAllMocks();
  vi.unmock("ioredis");
});

describe("runtime session store", () => {
  it("uses storage-backed sessions when Redis is not configured", async () => {
    delete process.env.REDIS_URL;

    const { storage } = await import("./storage");
    const { hashPassword } = await import("./auth");
    const { getRuntimeSessionStore } = await import("./sessionStore");

    const user = await storage.createUser({
      email: "fallback@example.com",
      passwordHash: hashPassword("Password123!"),
      name: "Fallback User",
    });

    const sessionStore = getRuntimeSessionStore();
    const created = await sessionStore.createSession({
      id: user.id,
      email: user.email,
      name: user.name,
    });

    const loaded = await sessionStore.getSession(created.token);
    expect(loaded?.user.email).toBe("fallback@example.com");

    await sessionStore.deleteSession(created.token);
    await expect(sessionStore.getSession(created.token)).resolves.toBeNull();
  });

  it("uses Redis-backed sessions when REDIS_URL is configured", async () => {
    process.env.REDIS_URL = "redis://mock:6379";

    class MockRedis {
      kv = new Map<string, string>();
      sets = new Map<string, Set<string>>();

      async connect() {
        return undefined;
      }

      async set(key: string, value: string) {
        this.kv.set(key, value);
        return "OK";
      }

      async get(key: string) {
        return this.kv.get(key) ?? null;
      }

      async sadd(key: string, value: string) {
        const existing = this.sets.get(key) ?? new Set<string>();
        existing.add(value);
        this.sets.set(key, existing);
        return existing.size;
      }

      async smembers(key: string) {
        return Array.from(this.sets.get(key) ?? []);
      }

      async expire() {
        return 1;
      }

      async srem(key: string, value: string) {
        const existing = this.sets.get(key);
        existing?.delete(value);
        return 1;
      }

      async del(...keys: string[]) {
        for (const key of keys) {
          this.kv.delete(key);
          this.sets.delete(key);
        }
        return keys.length;
      }
    }

    vi.doMock("ioredis", () => ({
      default: MockRedis,
    }));

    const { getRuntimeSessionStore } = await import("./sessionStore");
    const sessionStore = getRuntimeSessionStore();
    const created = await sessionStore.createSession({
      id: 42,
      email: "redis@example.com",
      name: "Redis User",
    });

    await expect(sessionStore.getSession(created.token)).resolves.toMatchObject({
      user: { id: 42, email: "redis@example.com", name: "Redis User" },
    });

    await sessionStore.updateSessionUser(created.token, {
      id: 42,
      email: "redis@example.com",
      name: "Updated Redis User",
    });
    await expect(sessionStore.getSession(created.token)).resolves.toMatchObject({
      user: { name: "Updated Redis User" },
    });

    await sessionStore.deleteSessionsForUser(42);
    await expect(sessionStore.getSession(created.token)).resolves.toBeNull();
  });
});

