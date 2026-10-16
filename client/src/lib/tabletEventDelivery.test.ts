/** S5-1: the acknowledgement rules for Talk taps. See docs/backlog/S5-1-tablet-event-queue-ack-rules.md §2. */
import { describe, expect, it, vi } from "vitest";
import {
  appendFailed,
  classifyIngestStatus,
  deliverPending,
  enforceCapacity,
  nextBackoffMs,
  oldestBatch,
  type PendingTabletEvent,
} from "./tabletEventDelivery";

const ev = (id: string): PendingTabletEvent => ({
  clientEventId: id,
  eventType: "communication_tap",
  payload: { text: id },
  occurredAt: "2026-10-10T00:00:00.000Z",
});

describe("classifyIngestStatus (S5-1)", () => {
  it.each([
    [200, "delivered"], [201, "delivered"],
    [401, "auth"], [403, "auth"],
    [400, "rejected"], [404, "rejected"], [409, "rejected"], [413, "rejected"], [422, "rejected"],
    [null, "retry"], [408, "retry"], [410, "retry"], [429, "retry"], [500, "retry"], [503, "retry"],
  ] as const)("%s → %s", (status, expected) => {
    expect(classifyIngestStatus(status)).toBe(expected);
  });
});

describe("deliverPending (S5-1)", () => {
  it("acknowledges the whole batch on 2xx", async () => {
    const send = vi.fn(async () => 201);
    await expect(deliverPending([ev("a"), ev("b")], send)).resolves.toEqual({ delivered: ["a", "b"], rejected: [], stop: null });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("isolates a rejected event by sending the batch one at a time", async () => {
    const send = vi.fn(async (events: PendingTabletEvent[]) => (events.some((e) => e.clientEventId === "bad") ? 400 : 201));

    const result = await deliverPending([ev("a"), ev("bad"), ev("c")], send);

    expect(result).toEqual({ delivered: ["a", "c"], rejected: [{ event: ev("bad"), status: 400 }], stop: null });
  });

  it("stops and keeps everything on an auth failure, or a temporary one", async () => {
    await expect(deliverPending([ev("a")], async () => 401)).resolves.toEqual({ delivered: [], rejected: [], stop: "auth" });
    await expect(deliverPending([ev("a")], async () => null)).resolves.toEqual({ delivered: [], rejected: [], stop: "retry" });
    await expect(deliverPending([ev("a")], async () => 503)).resolves.toEqual({ delivered: [], rejected: [], stop: "retry" });
  });

  it("keeps what one-at-a-time delivery achieved before an auth failure", async () => {
    const statuses = [400, 201, 401];
    const send = vi.fn(async () => statuses.shift() ?? 201);

    const result = await deliverPending([ev("a"), ev("b"), ev("c")], send);

    expect(result).toEqual({ delivered: ["a"], rejected: [], stop: "auth" });
  });
});

describe("oldestBatch (S5-1 review: first in, first out)", () => {
  it("takes the oldest events, oldest first, from a newest-first queue", () => {
    const queue = [ev("e5"), ev("e4"), ev("e3"), ev("e2"), ev("e1")];
    expect(oldestBatch(queue, 3).map((e) => e.clientEventId)).toEqual(["e1", "e2", "e3"]);
  });

  it("takes everything when the queue is shorter than a batch", () => {
    expect(oldestBatch([ev("b"), ev("a")], 25).map((e) => e.clientEventId)).toEqual(["a", "b"]);
    expect(oldestBatch([], 25)).toEqual([]);
  });
});

describe("queue capacity and the failed store (S5-1)", () => {
  it("moves the oldest events past capacity out, never silently", () => {
    // Newest first, as the queue stores them.
    const { queue, overflow } = enforceCapacity([ev("new"), ev("mid"), ev("old")], 2);
    expect(queue.map((e) => e.clientEventId)).toEqual(["new", "mid"]);
    expect(overflow.map((e) => e.clientEventId)).toEqual(["old"]);
  });

  it("counts every failed event and keeps the newest entries", () => {
    const first = appendFailed({ total: 0, entries: [] }, [{ event: ev("a"), status: 400 }], 2, "2026-10-10T00:00:00.000Z");
    const second = appendFailed(first, [{ event: ev("b"), status: "overflow" }, { event: ev("c"), status: 404 }], 2, "2026-10-10T00:00:01.000Z");
    expect(second.total).toBe(3);
    expect(second.entries.map((e) => e.event.clientEventId)).toEqual(["c", "b"]);
  });
});

describe("nextBackoffMs (S5-1)", () => {
  it("doubles from 2 s to a 60 s cap", () => {
    const seq: number[] = [];
    let ms: number | undefined;
    for (let i = 0; i < 8; i += 1) seq.push((ms = nextBackoffMs(ms)));
    expect(seq).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
  });
});
