import { describe, expect, it, vi } from "vitest";
import { publishEvent } from "./publish";
import type { AuxelEvent } from "./schemas";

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
  it("XADDs only the json field to auxel:events", async () => {
    const xadd = vi.fn().mockResolvedValue("1710000000000-0");
    const redis = { xadd } as unknown as import("ioredis").default;

    const id = await publishEvent(redis, SAMPLE);
    expect(id).toBe("1710000000000-0");
    expect(xadd).toHaveBeenCalledTimes(1);
    const args = xadd.mock.calls[0] as unknown[];
    expect(args[0]).toBe("auxel:events");
    expect(args[1]).toBe("*");
    expect(args[2]).toBe("json");
    expect(typeof args[3]).toBe("string");
    expect(JSON.parse(args[3] as string).eventId).toBe(SAMPLE.eventId);
    expect(args.length).toBe(4);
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
