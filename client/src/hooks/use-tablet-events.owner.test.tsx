/**
 * S5-1 §7: a queued tap is sent only with the child it was recorded for (audit F1).
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "../../../test/setup";
import { useTabletEvents } from "./use-tablet-events";

const LEGACY_QUEUE = "auxel_tablet_event_queue_v1";
const FAILED = "auxel_tablet_event_failed_v1";
const queueKey = (childId: number) => `auxel_tablet_event_queue_v2:${childId}`;

type Body = { childId: number; events: { payload: Record<string, unknown> }[] };
let sent: { childId: number; texts: string[] }[];
let offline: boolean;

function clearStorage() {
  for (const key of [LEGACY_QUEUE, FAILED, queueKey(1), queueKey(2)]) localStorage.removeItem(key);
}

beforeEach(() => {
  clearStorage();
  sent = [];
  offline = false;
  server.use(
    http.post("/api/tablet/events", async ({ request }) => {
      if (offline) return HttpResponse.json({ message: "unavailable" }, { status: 503 });
      const body = (await request.json()) as Body;
      sent.push({ childId: body.childId, texts: body.events.map((e) => String(e.payload.text)) });
      return HttpResponse.json({ accepted: body.events.length, deduped: 0 }, { status: 201 });
    }),
  );
});

afterEach(clearStorage);

describe("useTabletEvents: each queued tap belongs to its child (S5-1 §7)", () => {
  it("a tap queued for one child is never sent under another, and switching child queues under the new one", async () => {
    const { result, rerender } = renderHook(({ id }) => useTabletEvents(id), { initialProps: { id: 1 } });

    offline = true;
    act(() => result.current.enqueue("communication_tap", { text: "one: help" }));
    await act(() => result.current.flushOnce({ ignoreBackoff: true }));
    expect(sent).toEqual([]);

    offline = false;
    rerender({ id: 2 });
    act(() => result.current.enqueue("communication_tap", { text: "two: more time" }));
    await act(() => result.current.flushOnce({ ignoreBackoff: true }));
    expect(sent).toEqual([{ childId: 2, texts: ["two: more time"] }]);

    rerender({ id: 1 });
    await act(() => result.current.flushOnce({ ignoreBackoff: true }));
    expect(sent).toEqual([
      { childId: 2, texts: ["two: more time"] },
      { childId: 1, texts: ["one: help"] },
    ]);
  });

  it("taps in the old device-wide queue are never sent; they are counted as failed and the old queue is removed", async () => {
    localStorage.setItem(
      LEGACY_QUEUE,
      JSON.stringify([
        { clientEventId: "old-1", eventType: "communication_tap", payload: { text: "whose?" }, occurredAt: new Date().toISOString() },
      ]),
    );
    const { result } = renderHook(() => useTabletEvents(1));

    await act(() => result.current.flushOnce({ ignoreBackoff: true }));

    expect(sent).toEqual([]);
    expect(result.current.failedCount).toBe(1);
    expect(localStorage.getItem(LEGACY_QUEUE)).toBeNull();
    const failed = JSON.parse(localStorage.getItem(FAILED) ?? "{}") as { entries: { status: unknown }[] };
    expect(failed.entries.map((e) => e.status)).toEqual(["unattributed"]);
  });
});
