import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { publishEvent } from "./publish";
import type { AuxelEvent } from "./schemas";

// TEST-1: this file uses a fake Redis and checks the default "auxel" keys, so it pins that prefix for itself only.
beforeAll(() => {
  vi.stubEnv("REDIS_PREFIX", "auxel");
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const SAMPLE: AuxelEvent = {
  type: "behavior_event.created.v1",
  eventId: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  occurredAt: "2026-07-22T20:00:00.000Z",
  childId: 35,
  payload: {
    behaviorEventId: 12,
    severity: "medium",
    antecedent: "Transition",
    observedBehavior: "Crying",
    consequence: "Break offered",
  },
};

describe("publishEvent", () => {
  it("XADDs only the json field to auxel:events, capping the stream (S3-4)", async () => {
    const xadd = vi.fn().mockResolvedValue("1710000000000-0");
    const redis = { xadd } as unknown as import("ioredis").default;

    const id = await publishEvent(redis, SAMPLE);
    expect(id).toBe("1710000000000-0");
    expect(xadd).toHaveBeenCalledTimes(1);
    const args = xadd.mock.calls[0] as unknown[];
    expect(args.slice(0, 5)).toEqual(["auxel:events", "MAXLEN", "~", "1000000", "*"]);
    expect(args[5]).toBe("json");
    expect(typeof args[6]).toBe("string");
    expect(JSON.parse(args[6] as string).eventId).toBe(SAMPLE.eventId);
    expect(args.length).toBe(7);
  });

  it("takes the cap from opts, then EVENTS_STREAM_MAXLEN (S3-4)", async () => {
    const xadd = vi.fn().mockResolvedValue("1-0");
    const redis = { xadd } as unknown as import("ioredis").default;
    await publishEvent(redis, SAMPLE, { maxLen: 500 });
    expect((xadd.mock.calls[0] as unknown[])[3]).toBe("500");
    vi.stubEnv("EVENTS_STREAM_MAXLEN", "2500");
    await publishEvent(redis, SAMPLE);
    expect((xadd.mock.calls[1] as unknown[])[3]).toBe("2500");
    vi.stubEnv("EVENTS_STREAM_MAXLEN", "not-a-number");
    await publishEvent(redis, SAMPLE);
    expect((xadd.mock.calls[2] as unknown[])[3]).toBe("1000000");
    vi.unstubAllEnvs();
  });

  it("rejects invalid envelopes before XADD", async () => {
    const xadd = vi.fn();
    const redis = { xadd } as unknown as import("ioredis").default;
    await expect(
      publishEvent(redis, { ...SAMPLE, eventId: "not-a-uuid" } as AuxelEvent),
    ).rejects.toThrow();
    expect(xadd).not.toHaveBeenCalled();
  });
});
