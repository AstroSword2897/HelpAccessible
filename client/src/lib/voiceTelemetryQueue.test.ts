import { randomUUID } from "node:crypto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VOICE_TELEMETRY_MAX_DELAY_MS, type VoiceAnalyticsEventInput } from "@shared/routes";
import {
  classifyVoiceTelemetryStatus,
  createIndexedDbVoiceTelemetryStore,
  createMemoryVoiceTelemetryStore,
  createVoiceTelemetryQueue,
  newClientEventId,
  postVoiceTelemetryEvent,
  VOICE_TELEMETRY_ENVELOPE_VERSION,
  VOICE_TELEMETRY_MAX_QUEUED,
  type QueuedVoiceEvent,
  type VoiceTelemetryEnvelope,
  type VoiceTelemetrySendOutcome,
  type VoiceTelemetryStore,
} from "./voiceTelemetryQueue";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const T0 = Date.parse("2026-10-06T12:00:00.000Z");

const fallbackEvent: VoiceAnalyticsEventInput = {
  childId: 4,
  eventType: "fallback_used",
  provider: "browser",
  uiActionId: "aacSpeakButton",
  latencyMs: 1200,
  failureCode: "speak_failed",
};

/** The signed-in account the harness queue sends as. */
const OWNER = randomUUID();

function harness(
  outcomes: VoiceTelemetrySendOutcome[] = [],
  store: VoiceTelemetryStore = createMemoryVoiceTelemetryStore(),
  /** "unresolved": created before the app knows the account, as getVoiceTelemetryQueue does. */
  owner: string | null | "unresolved" = OWNER,
) {
  let nowMs = T0;
  const timers: { run: () => void; dueAt: number }[] = [];
  const sent: QueuedVoiceEvent[] = [];
  const send = vi.fn(async (event: QueuedVoiceEvent) => {
    sent.push(event);
    return outcomes.shift() ?? "delivered";
  });
  const queue = createVoiceTelemetryQueue({
    send,
    store,
    ...(owner === "unresolved" ? {} : { owner }),
    now: () => nowMs,
    setTimer: (run, delayMs) => {
      const timer = { run, dueAt: nowMs + delayMs };
      timers.push(timer);
      return () => timers.splice(timers.indexOf(timer), 1);
    },
  });
  return {
    queue,
    store,
    send,
    sent,
    timers,
    advance: (ms: number) => {
      nowMs += ms;
    },
  };
}

function envelope(clientEventId: string, occurredAt: string, overrides: Partial<VoiceTelemetryEnvelope> = {}): VoiceTelemetryEnvelope {
  return {
    version: VOICE_TELEMETRY_ENVELOPE_VERSION,
    clientEventId,
    owner: OWNER,
    attempts: 0,
    event: { ...fallbackEvent, clientEventId, occurredAt } as QueuedVoiceEvent,
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("voice telemetry queue", () => {
  it("stamps a v4 clientEventId and the device time, keeping ids the caller already set", async () => {
    const h = harness();

    const callerId = randomUUID();
    const callerTime = new Date(T0 - 60_000).toISOString();

    const stamped = await h.queue.enqueue(fallbackEvent);
    const kept = await h.queue.enqueue({ ...fallbackEvent, clientEventId: callerId, occurredAt: callerTime });

    expect(stamped.clientEventId).toMatch(UUID_V4);
    expect(stamped.clientEventId).not.toBe(callerId);
    expect(stamped.occurredAt).toBe(new Date(T0).toISOString());
    expect(kept.clientEventId).toBe(callerId);
    expect(kept.occurredAt).toBe(callerTime);
  });

  it("sends a delivered event once and removes it", async () => {
    const h = harness(["delivered"]);

    const stamped = await h.queue.enqueue(fallbackEvent);

    expect(h.sent).toEqual([stamped]);
    await expect(h.store.all()).resolves.toEqual([]);
  });

  it("drops an event the server refuses for good and never resends it", async () => {
    const h = harness(["rejected"]);

    await h.queue.enqueue(fallbackEvent);
    await h.queue.flush();

    expect(h.send).toHaveBeenCalledTimes(1);
    await expect(h.store.all()).resolves.toEqual([]);
  });

  it("keeps a failed event, waits out the backoff, then delivers the same clientEventId", async () => {
    const h = harness(["retry", "delivered"]);

    const stamped = await h.queue.enqueue(fallbackEvent);
    expect(await h.store.all()).toEqual([expect.objectContaining({ clientEventId: stamped.clientEventId, attempts: 1 })]);

    await h.queue.flush();
    expect(h.send).toHaveBeenCalledTimes(1);

    expect(h.timers).toHaveLength(1);
    h.advance(h.timers[0].dueAt - T0);
    h.timers[0].run();
    await h.queue.flush();

    expect(h.sent.map((e) => e.clientEventId)).toEqual([stamped.clientEventId, stamped.clientEventId]);
    await expect(h.store.all()).resolves.toEqual([]);
  });

  it("sends events that never failed before one that keeps failing", async () => {
    const h = harness(["retry"]);
    const failing = await h.queue.enqueue(fallbackEvent);
    h.advance(10 * 60 * 1000);

    const fresh = await h.queue.enqueue({ ...fallbackEvent, eventType: "tts_failed" });

    expect(h.sent.map((e) => e.clientEventId)).toEqual([failing.clientEventId, fresh.clientEventId, failing.clientEventId]);
  });

  it("drops envelopes past the delivery window or from another envelope version without sending them", async () => {
    const store = createMemoryVoiceTelemetryStore();
    const [tooOld, otherVersion, atLimit] = [randomUUID(), randomUUID(), randomUUID()];
    await store.put(envelope(tooOld, new Date(T0 - VOICE_TELEMETRY_MAX_DELAY_MS - 1).toISOString()));
    await store.put(envelope(otherVersion, new Date(T0).toISOString(), { version: 1 as typeof VOICE_TELEMETRY_ENVELOPE_VERSION }));
    await store.put(envelope(atLimit, new Date(T0 - VOICE_TELEMETRY_MAX_DELAY_MS).toISOString()));
    const h = harness([], store);

    await h.queue.flush();

    expect(h.sent.map((e) => e.clientEventId)).toEqual([atLimit]);
    await expect(store.all()).resolves.toEqual([]);
  });

  it("drops the oldest envelope when the queue is full", async () => {
    const store = createMemoryVoiceTelemetryStore();
    const queuedIds = Array.from({ length: VOICE_TELEMETRY_MAX_QUEUED }, () => randomUUID());
    for (const [i, id] of queuedIds.entries()) {
      await store.put(envelope(id, new Date(T0 - (VOICE_TELEMETRY_MAX_QUEUED - i) * 1000).toISOString()));
    }
    const h = harness(["retry"], store);

    const stamped = await h.queue.enqueue(fallbackEvent);

    const ids = (await store.all()).map((e) => e.clientEventId);
    expect(ids).toHaveLength(VOICE_TELEMETRY_MAX_QUEUED);
    expect(ids).not.toContain(queuedIds[0]);
    expect(ids).toContain(queuedIds[1]);
    expect(ids).toContain(stamped.clientEventId);
  });

  it("makes one direct attempt when storage fails", async () => {
    const broken: VoiceTelemetryStore = {
      all: async () => [],
      put: async () => {
        throw new Error("QuotaExceededError");
      },
      remove: async () => {},
    };
    const h = harness(["retry"], broken);

    const stamped = await h.queue.enqueue(fallbackEvent);

    expect(h.sent).toEqual([stamped]);
  });

  it("flushes as soon as the device comes back online, ignoring the remaining backoff", async () => {
    const h = harness(["retry", "delivered"]);
    const detach = h.queue.start();
    await h.queue.enqueue(fallbackEvent);
    expect(h.send).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event("online"));
    await h.queue.flush();

    expect(h.send).toHaveBeenCalledTimes(2);
    await expect(h.store.all()).resolves.toEqual([]);
    detach();
  });
});

describe("classifyVoiceTelemetryStatus", () => {
  it.each([
    [201, "delivered"],
    [200, "delivered"],
    [400, "rejected"],
    [403, "rejected"],
    [404, "rejected"],
    [401, "retry"],
    [408, "retry"],
    [429, "retry"],
    [500, "retry"],
    [503, "retry"],
  ] as const)("status %i → %s", (status, outcome) => {
    expect(classifyVoiceTelemetryStatus(status)).toBe(outcome);
  });
});

describe("postVoiceTelemetryEvent", () => {
  const event = { ...fallbackEvent, clientEventId: randomUUID(), occurredAt: new Date(T0).toISOString() } as QueuedVoiceEvent;

  it("posts the stamped event as JSON and maps the status", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(postVoiceTelemetryEvent(event)).resolves.toBe("rejected");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/voice-analytics/event",
      expect.objectContaining({ method: "POST", body: JSON.stringify(event) }),
    );
  });

  it("treats a network error as retry", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }));

    await expect(postVoiceTelemetryEvent(event)).resolves.toBe("retry");
  });
});

describe("newClientEventId", () => {
  it("builds a v4 id from getRandomValues where randomUUID is missing (plain-http origins)", () => {
    vi.stubGlobal("crypto", { getRandomValues: (bytes: Uint8Array) => bytes.fill(0xff) });

    expect(newClientEventId()).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
  });
});

describe("IndexedDB voice telemetry store", () => {
  it("keeps one envelope per clientEventId and removes by id", async () => {
    const store = createIndexedDbVoiceTelemetryStore(new IDBFactory());
    const [first, second] = [randomUUID(), randomUUID()];
    await store.put(envelope(first, new Date(T0).toISOString()));
    await store.put(envelope(first, new Date(T0).toISOString(), { attempts: 3 }));
    await store.put(envelope(second, new Date(T0).toISOString()));

    const attemptsById = new Map((await store.all()).map((e) => [e.clientEventId, e.attempts]));
    expect(attemptsById).toEqual(new Map([[first, 3], [second, 0]]));

    await store.remove([first]);
    expect((await store.all()).map((e) => e.clientEventId)).toEqual([second]);
  });
});

describe("voice telemetry queue on a shared tablet (PR #189 review)", () => {
  it("never sends another account's events: switching account deletes them", async () => {
    const h = harness(["retry"]);
    const queuedByFirst = await h.queue.enqueue(fallbackEvent); // stays queued after the failed send
    h.send.mockClear();
    h.sent.length = 0;

    await h.queue.setOwner(randomUUID());

    expect(await h.store.all()).toEqual([]);
    expect(h.sent.map((e) => e.clientEventId)).not.toContain(queuedByFirst.clientEventId);
  });

  it("pauses while signed out, then sends when the same account signs back in", async () => {
    const h = harness(["retry", "delivered"]);
    const queued = await h.queue.enqueue(fallbackEvent);
    h.advance(10 * 60 * 1000);

    await h.queue.setOwner(null);
    await h.queue.flush();
    expect(h.send).toHaveBeenCalledTimes(1); // only the original failed attempt
    expect((await h.store.all()).map((e) => e.clientEventId)).toEqual([queued.clientEventId]);

    await h.queue.setOwner(OWNER);
    expect(h.sent.map((e) => e.clientEventId)).toEqual([queued.clientEventId, queued.clientEventId]);
    expect(await h.store.all()).toEqual([]);
  });

  it("holds an event from before the account is known and sends it as the account that resolves", async () => {
    const h = harness(["retry", "delivered"], createMemoryVoiceTelemetryStore(), "unresolved");

    const held = await h.queue.enqueue(fallbackEvent);
    expect(h.sent).toEqual([]);
    expect(await h.store.all()).toEqual([]); // nothing stored without an owner

    await h.queue.setOwner(OWNER);
    // The first attempt fails; the event is now stored for that account and retried, not lost.
    expect(h.sent.map((e) => e.clientEventId)).toEqual([held.clientEventId]);
    expect((await h.store.all()).map((e) => [e.clientEventId, e.owner])).toEqual([[held.clientEventId, OWNER]]);

    h.advance(60 * 1000);
    h.timers.shift()?.run();
    await h.queue.flush();
    expect(h.sent.map((e) => e.clientEventId)).toEqual([held.clientEventId, held.clientEventId]);
    expect(await h.store.all()).toEqual([]);
  });

  it("drops held events when the account resolves to signed out: no account could send them", async () => {
    const h = harness([], createMemoryVoiceTelemetryStore(), "unresolved");
    await h.queue.enqueue(fallbackEvent);

    await h.queue.setOwner(null);
    await h.queue.setOwner(randomUUID());

    expect(h.send).not.toHaveBeenCalled();
    expect(await h.store.all()).toEqual([]);
  });

  it("keeps an event that finishes after sign-out for the account that signed out", async () => {
    const h = harness(["delivered"]);
    await h.queue.setOwner(null);

    const late = await h.queue.enqueue(fallbackEvent);
    expect(h.send).not.toHaveBeenCalled(); // no session to send it under
    expect((await h.store.all()).map((e) => [e.clientEventId, e.owner])).toEqual([[late.clientEventId, OWNER]]);

    await h.queue.setOwner(OWNER);
    expect(h.sent.map((e) => e.clientEventId)).toEqual([late.clientEventId]);
    expect(await h.store.all()).toEqual([]);
  });

  it("deletes an event that finished after sign-out when a different account signs in", async () => {
    const h = harness();
    await h.queue.setOwner(null);
    await h.queue.enqueue(fallbackEvent);

    await h.queue.setOwner(randomUUID());

    expect(h.send).not.toHaveBeenCalled();
    expect(await h.store.all()).toEqual([]);
  });

  it("does not delete the new account's event when the account changes while a drain is reading", async () => {
    const memory = createMemoryVoiceTelemetryStore();
    let releaseRead: () => void = () => {};
    let pauseNext = false;
    const store: VoiceTelemetryStore = {
      ...memory,
      all: async () => {
        if (pauseNext) {
          pauseNext = false;
          await new Promise<void>((resolve) => {
            releaseRead = resolve;
          });
        }
        return memory.all();
      },
    };
    const h = harness([], store);
    const nextAccount = randomUUID();

    pauseNext = true;
    const drainForFirst = h.queue.flush(); // reads the store, paused
    const switching = h.queue.setOwner(nextAccount);
    const queuedByNext = h.queue.enqueue(fallbackEvent);
    await vi.waitFor(async () => expect(await memory.all()).toHaveLength(1)); // stored before the read returns
    releaseRead();
    const [, , event] = await Promise.all([drainForFirst, switching, queuedByNext]);

    expect(h.sent.map((e) => e.clientEventId)).toEqual([event.clientEventId]);
    expect(await memory.all()).toEqual([]);
  });

  it("drops envelopes queued before account scoping (version 1, no owner)", async () => {
    const store = createMemoryVoiceTelemetryStore();
    const legacyId = randomUUID();
    await store.put({ version: 1, clientEventId: legacyId, attempts: 0, event: { ...fallbackEvent, clientEventId: legacyId, occurredAt: new Date(T0).toISOString() } } as unknown as VoiceTelemetryEnvelope);
    const h = harness([], store);

    await h.queue.flush();

    expect(h.send).not.toHaveBeenCalled();
    expect(await store.all()).toEqual([]);
  });
});
