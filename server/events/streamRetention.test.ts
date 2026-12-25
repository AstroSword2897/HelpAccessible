/** @vitest-environment node */
/**
 * S3-4 §2.4: the events stream keeps 30 days, and a deleted account's children's entries are removed by
 * the daily job, so they outlive the deletion by at most a day.
 */
import type Redis from "ioredis";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../storage";
import { runStreamRetention, STREAM_RETENTION_DAYS } from "./streamRetention";

// TEST-1: this file uses a fake Redis and checks the default "auxel" keys, so it pins that prefix for itself only.
beforeAll(() => {
  vi.stubEnv("REDIS_PREFIX", "auxel");
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const KEY = "auxel:events";
const DAY = 24 * 60 * 60 * 1000;

/** Enough of a Redis stream to check the job: ids are `<ms>-<seq>`, ordered, and XRANGE pages. */
class FakeStreamRedis {
  entries: Array<{ id: string; json: string }> = [];
  values = new Map<string, string>();

  add(ms: number, childId: number, seq = 0) {
    this.entries.push({ id: `${ms}-${seq}`, json: JSON.stringify({ childId, eventId: `${ms}-${seq}` }) });
    this.entries.sort((a, b) => cmp(a.id, b.id));
  }

  async xtrim(key: string, strategy: string, minId: string) {
    // Exact MINID: `~` would let old entries outlive the window (S3-4, seen on a real Redis).
    expect([key, strategy]).toEqual([KEY, "MINID"]);
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => cmp(e.id, minId) >= 0);
    return before - this.entries.length;
  }

  async xrange(key: string, start: string, end: string, count: string, n: number) {
    expect([key, end, count]).toEqual([KEY, "+", "COUNT"]);
    const exclusive = start.startsWith("(");
    const from = exclusive ? start.slice(1) : start;
    return this.entries
      .filter((e) => from === "-" || (exclusive ? cmp(e.id, from) > 0 : cmp(e.id, from) >= 0))
      .slice(0, n)
      .map((e) => [e.id, ["json", e.json]] as [string, string[]]);
  }

  async xdel(key: string, ...ids: string[]) {
    expect(key).toBe(KEY);
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => !ids.includes(e.id));
    return before - this.entries.length;
  }

  async set(key: string, value: string, px: string, ms: number, nx: string) {
    expect([px, nx]).toEqual(["PX", "NX"]);
    expect(ms).toBeGreaterThan(0);
    if (this.values.has(key)) return null;
    this.values.set(key, value);
    return "OK";
  }

  async get(key: string) {
    return this.values.get(key) ?? null;
  }

  async del(key: string) {
    return this.values.delete(key) ? 1 : 0;
  }
}

function cmp(a: string, b: string): number {
  const [am, as] = a.split("-").map(Number);
  const [bm, bs] = b.split("-").map(Number);
  return am - bm || as - bs;
}

const asRedis = (fake: FakeStreamRedis) => fake as unknown as Redis;
const childOf = (fake: FakeStreamRedis) => fake.entries.map((e) => (JSON.parse(e.json) as { childId: number }).childId);

async function deletedFamily(storage: MemoryStorage) {
  const user = await storage.createUser({ email: `s-${Math.random()}@example.com`, passwordHash: "h", name: "S", role: "caregiver" });
  const child = await storage.createChildProfile({ userId: user.id, name: "kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
  await storage.deleteAccountData(user.id, []);
  return child.id;
}

describe("events stream retention (S3-4)", () => {
  it("keeps 30 days", () => {
    expect(STREAM_RETENTION_DAYS).toBe(30);
  });

  it("trims entries older than 30 days and keeps newer ones", async () => {
    const now = new Date("2026-10-15T12:00:00Z");
    const fake = new FakeStreamRedis();
    fake.add(now.getTime() - 31 * DAY, 7);
    fake.add(now.getTime() - 29 * DAY, 8);
    fake.add(now.getTime() - DAY, 9);

    const result = await runStreamRetention(asRedis(fake), new MemoryStorage(), { now });

    expect(result).toMatchObject({ ran: true, trimmed: 1, removed: 0 });
    expect(childOf(fake)).toEqual([8, 9]);
  });

  it("removes every entry for a deleted account's children, across pages, and keeps other children's", async () => {
    const storage = new MemoryStorage();
    const gone = await deletedFamily(storage);
    const now = new Date();
    const fake = new FakeStreamRedis();
    for (let i = 0; i < 25; i += 1) {
      fake.add(now.getTime() - DAY + i, i % 2 === 0 ? gone : 4242);
    }

    const result = await runStreamRetention(asRedis(fake), storage, { now, batch: 4 });

    expect(result).toMatchObject({ ran: true, removed: 13 });
    expect(childOf(fake).every((id) => id === 4242)).toBe(true);
    expect(fake.entries).toHaveLength(12);
  });

  it("an entry that is not valid JSON is left alone, not fatal", async () => {
    const storage = new MemoryStorage();
    const gone = await deletedFamily(storage);
    const fake = new FakeStreamRedis();
    fake.entries.push({ id: `${Date.now()}-0`, json: "{not json" });
    fake.add(Date.now(), gone, 1);

    const result = await runStreamRetention(asRedis(fake), storage, {});

    expect(result).toMatchObject({ ran: true, removed: 1 });
    expect(fake.entries.map((e) => e.json)).toEqual(["{not json"]);
  });

  it("does not run while another instance holds the lock, and releases its own", async () => {
    const fake = new FakeStreamRedis();
    fake.values.set("auxel:lock:stream-retention", "someone-else");

    expect(await runStreamRetention(asRedis(fake), new MemoryStorage(), {})).toEqual({ ran: false, trimmed: 0, removed: 0 });
    expect(fake.values.get("auxel:lock:stream-retention")).toBe("someone-else");

    fake.values.clear();
    await runStreamRetention(asRedis(fake), new MemoryStorage(), {});
    expect(fake.values.size).toBe(0);
  });
});
