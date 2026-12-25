import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ack, ensureConsumerGroup, readGroup } from "./consume";

// TEST-1: this file uses a fake Redis and checks the default "auxel" keys, so it pins that prefix for itself only.
beforeAll(() => {
  vi.stubEnv("REDIS_PREFIX", "auxel");
});
afterAll(() => {
  vi.unstubAllEnvs();
});

describe("ensureConsumerGroup", () => {
  it("creates group with $ and MKSTREAM", async () => {
    const xgroup = vi.fn().mockResolvedValue("OK");
    const redis = { xgroup } as unknown as import("ioredis").default;
    await ensureConsumerGroup(redis, { group: "g1" });
    expect(xgroup).toHaveBeenCalledWith("CREATE", "auxel:events", "g1", "$", "MKSTREAM");
  });

  it("swallows BUSYGROUP", async () => {
    const xgroup = vi.fn().mockRejectedValue(new Error("BUSYGROUP Consumer Group name already exists"));
    const redis = { xgroup } as unknown as import("ioredis").default;
    await expect(ensureConsumerGroup(redis, { group: "g1" })).resolves.toBeUndefined();
  });
});

describe("readGroup / ack", () => {
  it("reads with > and parses json field", async () => {
    const envelope = {
      type: "crisis.fired.v1",
      eventId: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      occurredAt: "2026-07-22T20:00:00.000Z",
      childId: 1,
      payload: {
        crisisEventId: 1,
        triggerType: "caregiver_sos",
        severity: "urgent",
        triggerPayload: {},
      },
    };
    const xreadgroup = vi.fn().mockResolvedValue([
      [
        "auxel:events",
        [["1-0", ["json", JSON.stringify(envelope)]]],
      ],
    ]);
    const xack = vi.fn().mockResolvedValue(0);
    const redis = { xreadgroup, xack } as unknown as import("ioredis").default;

    const messages = await readGroup(redis, { group: "g1", consumer: "c1", blockMs: 1 });
    expect(xreadgroup.mock.calls[0]).toEqual([
      "GROUP",
      "g1",
      "c1",
      "COUNT",
      10,
      "BLOCK",
      1,
      "STREAMS",
      "auxel:events",
      ">",
    ]);
    expect(messages).toHaveLength(1);
    expect(messages[0].event.type).toBe("crisis.fired.v1");
  });

  it("acks poison entries with invalid json", async () => {
    const xreadgroup = vi.fn().mockResolvedValue([
      ["auxel:events", [["2-0", ["json", "{not-json"]]]],
    ]);
    const xack = vi.fn().mockResolvedValue(1);
    const redis = { xreadgroup, xack } as unknown as import("ioredis").default;
    const messages = await readGroup(redis, { group: "g1", consumer: "c1", blockMs: 1 });
    expect(messages).toHaveLength(0);
    expect(xack).toHaveBeenCalledWith("auxel:events", "g1", "2-0");
  });

  it("ack forwards ids", async () => {
    const xack = vi.fn().mockResolvedValue(2);
    const redis = { xack } as unknown as import("ioredis").default;
    await expect(ack(redis, { group: "g1", streamIds: ["1-0", "2-0"] })).resolves.toBe(2);
  });
});
