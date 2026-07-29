import { afterEach, describe, expect, it, vi } from "vitest";
import { hashToken } from "./security/token";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("runtime session store", () => {
  it("uses storage-backed sessions when Redis is not configured", async () => {
    delete process.env.REDIS_URL;

    const { storage } = await import("./storage");
    const { hashPassword } = await import("./auth");
    const { getRuntimeSessionStore } = await import("./sessionStore");

    const user = await storage.createUser({
      email: "fallback@example.com",
      passwordHash: await hashPassword("Password123!ab"),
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
    process.env.REDIS_PREFIX = "auxel";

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

    const mock = new MockRedis();
    vi.doMock("ioredis", () => ({
      default: class {
        constructor() {
          return mock;
        }
      },
    }));

    const { getRuntimeSessionStore } = await import("./sessionStore");
    const sessionStore = getRuntimeSessionStore();
    const created = await sessionStore.createSession({
      id: 42,
      email: "redis@example.com",
      name: "Redis User",
    });

    const digest = hashToken(created.token);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(mock.kv.has(`auxel:session:${digest}`)).toBe(true);
    expect(mock.kv.has(`auxel:session:${created.token}`)).toBe(false);
    for (const key of mock.kv.keys()) {
      expect(key).not.toContain(created.token);
    }
    const userSet = mock.sets.get("auxel:user-sessions:42");
    expect(userSet?.has(digest)).toBe(true);
    expect(userSet?.has(created.token)).toBe(false);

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
