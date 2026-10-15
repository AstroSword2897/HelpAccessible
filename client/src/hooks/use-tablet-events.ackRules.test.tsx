/**
 * S5-1: the real hook against MSW. An expired session never navigates away from Talk; one bad event
 * doesn't block later taps; repeated server errors never stop sync for good.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "../../../test/setup";
import { useTabletEvents } from "./use-tablet-events";

// Every test here uses child 1; the queue is per child (S5-1 §7).
const QUEUE = "auxel_tablet_event_queue_v2:1";
const FAILED = "auxel_tablet_event_failed_v1";
const stored = new Set<string>();
let reply: (body: { events: { clientEventId: string; payload: Record<string, unknown> }[] }) => Response;

const queued = () => (JSON.parse(localStorage.getItem(QUEUE) ?? "[]") as unknown[]).length;

beforeEach(() => {
  localStorage.removeItem(QUEUE);
  localStorage.removeItem(FAILED);
  stored.clear();
  window.history.replaceState(null, "", "/child");
  reply = (body) => {
    for (const e of body.events) stored.add(String(e.payload.text));
    return HttpResponse.json({ accepted: body.events.length, deduped: 0 }, { status: 201 });
  };
  server.use(
    http.post("/api/tablet/events", async ({ request }) => reply((await request.json()) as never)),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem(QUEUE);
  localStorage.removeItem(FAILED);
});

describe("useTabletEvents acknowledgement rules (S5-1)", () => {
  it("an expired session keeps the taps and never leaves the page; sync resumes when the page is visible again", async () => {
    // jsdom doesn't navigate, so record any attempt to (apiFetch's 401 redirect sets location.href).
    const navigations: string[] = [];
    vi.stubGlobal("location", {
      ...window.location,
      pathname: "/child",
      get href() {
        return "http://localhost/child";
      },
      set href(value: string) {
        navigations.push(value);
      },
    });
    reply = () => HttpResponse.json({ message: "Not signed in" }, { status: 401 });
    const { result } = renderHook(() => useTabletEvents(1));

    act(() => result.current.enqueue("communication_tap", { text: "help" }));
    await act(() => result.current.flushOnce());

    expect(navigations).toEqual([]);
    expect(queued()).toBe(1);
    expect(result.current.pausedForAuth).toBe(true);

    reply = (body) => {
      for (const e of body.events) stored.add(String(e.payload.text));
      return HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 });
    };
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(stored.has("help")).toBe(true);
    expect(queued()).toBe(0);
    expect(result.current.pausedForAuth).toBe(false);
  });

  it("one invalid event goes to the failed store and the others, and later taps, are delivered", async () => {
    reply = (body) => {
      if (body.events.some((e) => e.payload.text === "bad")) return HttpResponse.json({ message: "invalid" }, { status: 400 });
      for (const e of body.events) stored.add(String(e.payload.text));
      return HttpResponse.json({ accepted: body.events.length, deduped: 0 }, { status: 201 });
    };
    const { result } = renderHook(() => useTabletEvents(1));

    act(() => {
      result.current.enqueue("communication_tap", { text: "one" });
      result.current.enqueue("communication_tap", { text: "bad" });
      result.current.enqueue("communication_tap", { text: "two" });
    });
    await act(() => result.current.flushOnce());
    act(() => result.current.enqueue("communication_tap", { text: "three" }));
    await act(() => result.current.flushOnce());

    expect([...stored].sort()).toEqual(["one", "three", "two"]);
    expect(queued()).toBe(0);
    expect(result.current.failedCount).toBe(1);
    expect(JSON.parse(localStorage.getItem(FAILED) ?? "{}").entries[0]).toMatchObject({ status: 400 });
  });

  it("after many server errors, a later success still delivers (no permanent pause)", async () => {
    let failures = 10;
    reply = (body) => {
      if (failures > 0) {
        failures -= 1;
        return HttpResponse.json({ message: "down" }, { status: 500 });
      }
      for (const e of body.events) stored.add(String(e.payload.text));
      return HttpResponse.json({ accepted: body.events.length, deduped: 0 }, { status: 201 });
    };
    const { result } = renderHook(() => useTabletEvents(1));
    act(() => result.current.enqueue("communication_tap", { text: "eventually" }));

    for (let i = 0; i < 11; i += 1) {
      await act(() => result.current.flushOnce({ ignoreBackoff: true }));
    }

    expect(stored.has("eventually")).toBe(true);
    expect(queued()).toBe(0);
  });

  it("past capacity, the oldest taps are counted in the failed store, never dropped silently", async () => {
    const { result } = renderHook(() => useTabletEvents(1));

    act(() => {
      for (let i = 0; i < 2001; i += 1) result.current.enqueue("communication_tap", { text: `t${i}` });
    });

    expect(queued()).toBe(2000);
    expect(result.current.failedCount).toBe(1);
    const failed = JSON.parse(localStorage.getItem(FAILED) ?? "{}");
    expect(failed.entries[0]).toMatchObject({ status: "overflow", event: { payload: { text: "t0" } } });
    // 2001 enqueues each rewrite the stored queue: about 1 s alone, over 5 s under a full-suite run.
  }, 20_000);

  // Review of PR #229: delivery took the 25 newest, so under a steady stream of taps the oldest
  // waited longest and were the first evicted at capacity.
  it("delivers the oldest taps first, in the order they happened", async () => {
    const batches: string[][] = [];
    reply = (body) => {
      batches.push(body.events.map((e) => String(e.payload.text)));
      for (const e of body.events) stored.add(String(e.payload.text));
      return HttpResponse.json({ accepted: body.events.length, deduped: 0 }, { status: 201 });
    };
    const { result } = renderHook(() => useTabletEvents(1));
    act(() => {
      for (let i = 0; i < 30; i += 1) result.current.enqueue("communication_tap", { text: `t${i}` });
    });

    await act(() => result.current.flushOnce({ ignoreBackoff: true }));

    expect(batches[0]).toEqual(Array.from({ length: 25 }, (_, i) => `t${i}`));
    expect(queued()).toBe(5);
  });
});
