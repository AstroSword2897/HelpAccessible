import { describe, expect, it } from "vitest";
import {
  computeWindowBounds,
  inHalfOpenInterval,
  MS_DAY,
  partitionEventsByWindow,
} from "./windowing";

const NOW = new Date("2026-05-28T12:00:00.000Z");
const NOW_MS = NOW.getTime();

describe("computeWindowBounds", () => {
  it("computes main window and prior window from windowDays", () => {
    const bounds = computeWindowBounds(28, NOW);
    expect(bounds.nowMs).toBe(NOW_MS);
    expect(bounds.windowStartMs).toBe(NOW_MS - 28 * MS_DAY);
    expect(bounds.recentStartMs).toBe(NOW_MS - 28 * MS_DAY);
    expect(bounds.priorStartMs).toBe(NOW_MS - 56 * MS_DAY);
  });

  it("scales bounds for other window lengths", () => {
    const bounds = computeWindowBounds(14, NOW);
    expect(bounds.windowStartMs).toBe(NOW_MS - 14 * MS_DAY);
    expect(bounds.priorStartMs).toBe(NOW_MS - 28 * MS_DAY);
  });
});

describe("inHalfOpenInterval", () => {
  it("includes start and excludes end", () => {
    expect(inHalfOpenInterval(10, 10, 20)).toBe(true);
    expect(inHalfOpenInterval(19, 10, 20)).toBe(true);
    expect(inHalfOpenInterval(20, 10, 20)).toBe(false);
    expect(inHalfOpenInterval(9, 10, 20)).toBe(false);
  });

  it("handles equal start and end as empty", () => {
    expect(inHalfOpenInterval(5, 5, 5)).toBe(false);
  });
});

describe("partitionEventsByWindow", () => {
  it("keeps events on inclusive [windowStart, now] bounds", () => {
    const windowStartMs = NOW_MS - 7 * MS_DAY;
    const events = [
      { id: 1, occurredAt: new Date(windowStartMs).toISOString() },
      { id: 2, occurredAt: new Date(NOW_MS).toISOString() },
      { id: 3, occurredAt: new Date(windowStartMs - 1).toISOString() },
      { id: 4, occurredAt: new Date(NOW_MS + 1).toISOString() },
    ];
    const { inWindow, skipped } = partitionEventsByWindow(events, windowStartMs, NOW_MS, "abc");
    expect(inWindow.map((e) => e.id)).toEqual([1, 2]);
    expect(skipped).toHaveLength(0);
  });

  it("quarantines invalid timestamps as skipped", () => {
    const events = [
      { id: 10, occurredAt: "not-a-date" },
      { id: 11, occurredAt: null },
      { id: 12, occurredAt: new Date(NOW_MS - MS_DAY).toISOString() },
      { clientEventId: "client-x", occurredAt: "" },
    ];
    const { inWindow, skipped } = partitionEventsByWindow(
      events,
      NOW_MS - 7 * MS_DAY,
      NOW_MS,
      "tablet",
    );
    expect(inWindow).toHaveLength(1);
    expect(inWindow[0]?.id).toBe(12);
    expect(skipped).toHaveLength(3);
    expect(skipped.every((s) => s.reason === "invalid_timestamp")).toBe(true);
    expect(skipped.every((s) => s.source === "tablet")).toBe(true);
    expect(skipped.map((s) => s.eventId)).toEqual([10, 11, "client-x"]);
  });

  it("uses unknown eventId when id and clientEventId are missing", () => {
    const { skipped } = partitionEventsByWindow(
      [{ occurredAt: "bad" }],
      0,
      NOW_MS,
      "abc",
    );
    expect(skipped[0]?.eventId).toBe("unknown");
    expect(skipped[0]?.rawOccurredAt).toBe("bad");
  });

  it("does not treat half-open recent intervals the same as inclusive main window at now", () => {
    // Document B1: main window includes nowMs; half-open recent excludes end.
    const bounds = computeWindowBounds(28, NOW);
    expect(inHalfOpenInterval(bounds.nowMs, bounds.recentStartMs, bounds.nowMs)).toBe(false);
    const { inWindow } = partitionEventsByWindow(
      [{ id: 1, occurredAt: new Date(bounds.nowMs).toISOString() }],
      bounds.windowStartMs,
      bounds.nowMs,
      "abc",
    );
    expect(inWindow).toHaveLength(1);
  });
});
