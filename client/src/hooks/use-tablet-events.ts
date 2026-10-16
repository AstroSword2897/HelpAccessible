import { useEffect, useMemo, useRef, useState } from "react";
import { ZodError } from "zod";
import { api } from "@shared/routes";
import { apiFetch, ApiError } from "@/lib/apiFetch";
import { aacTabletEventsIngestPath } from "@/lib/aac/viaService";
import type { TabletEventType } from "@shared/schema";
import {
  appendFailed,
  deliverPending,
  enforceCapacity,
  nextBackoffMs,
  oldestBatch,
  type FailedStatus,
  type FailedStore,
  type IngestStatus,
  type PendingTabletEvent,
} from "@/lib/tabletEventDelivery";

/** One queue per child: a tap is only ever sent with the child it was recorded for (S5-1 §7). */
const queueKey = (childId: number) => `auxel_tablet_event_queue_v2:${childId}`;
/** The old device-wide queue. Its events name no child, so they are never sent. */
const LEGACY_STORAGE_KEY = "auxel_tablet_event_queue_v1";
const FAILED_STORAGE_KEY = "auxel_tablet_event_failed_v1";
/** S5-1: room for a long offline stretch; overflow is counted in the failed store, never dropped silently. */
const MAX_QUEUE = 2000;
const MAX_FAILED_KEPT = 500;
const FLUSH_MAX_BATCH = 25;

function safeParseQueue(raw: string | null): PendingTabletEvent[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(Boolean) as PendingTabletEvent[];
  } catch {
    return [];
  }
}

function safeParseFailed(raw: string | null): FailedStore {
  try {
    const parsed = raw ? (JSON.parse(raw) as FailedStore) : null;
    if (parsed && typeof parsed.total === "number" && Array.isArray(parsed.entries)) return parsed;
  } catch {
    // fall through
  }
  return { total: 0, entries: [] };
}

function uuid(): string {
  return globalThis.crypto?.randomUUID?.() ?? `evt-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/**
 * Queues the tablet's events (Talk taps, mode changes, support requests) on the device and delivers
 * them under the S5-1 acknowledgement rules (lib/tabletEventDelivery.ts). An expired session pauses
 * delivery but never navigates: the child stays on Talk.
 */
export function useTabletEvents(childId: number | null) {
  const [queuedCount, setQueuedCount] = useState(0);
  const [syncPending, setSyncPending] = useState(false);
  /** True while the server refuses this session (401/403); events stay queued. */
  const [pausedForAuth, setPausedForAuth] = useState(false);
  const [failedCount, setFailedCount] = useState(0);
  const flushingRef = useRef(false);
  const pausedForAuthRef = useRef(false);
  const backoffMsRef = useRef<number | undefined>(undefined);
  const nextAttemptAtRef = useRef(0);

  const enabled = childId != null;

  const readQueue = () => {
    if (typeof window === "undefined" || childId == null) return [] as PendingTabletEvent[];
    try {
      return safeParseQueue(window.localStorage.getItem(queueKey(childId)));
    } catch {
      return [] as PendingTabletEvent[];
    }
  };

  const readFailed = (): FailedStore => {
    if (typeof window === "undefined") return { total: 0, entries: [] };
    try {
      return safeParseFailed(window.localStorage.getItem(FAILED_STORAGE_KEY));
    } catch {
      return { total: 0, entries: [] };
    }
  };

  const recordFailed = (added: { event: PendingTabletEvent; status: FailedStatus }[]) => {
    if (added.length === 0 || typeof window === "undefined") return;
    const next = appendFailed(readFailed(), added, MAX_FAILED_KEPT, new Date().toISOString());
    try {
      window.localStorage.setItem(FAILED_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // storage unavailable: the count below still reflects it for this session
    }
    setFailedCount(next.total);
  };

  const writeQueue = (next: PendingTabletEvent[]) => {
    if (typeof window === "undefined" || childId == null) return;
    const { queue, overflow } = enforceCapacity(next, MAX_QUEUE);
    recordFailed(overflow.map((event) => ({ event, status: "overflow" as const })));
    try {
      window.localStorage.setItem(queueKey(childId), JSON.stringify(queue));
      setQueuedCount(queue.length);
    } catch {
      // localStorage unavailable in restricted browsers (e.g. Safari private mode)
    }
  };

  const setAuthPause = (paused: boolean) => {
    pausedForAuthRef.current = paused;
    setPausedForAuth(paused);
  };

  /** Moves the old device-wide queue to the failed store: its taps can't be tied to a child. */
  const retireLegacyQueue = () => {
    try {
      const legacy = safeParseQueue(window.localStorage.getItem(LEGACY_STORAGE_KEY));
      recordFailed(legacy.map((event) => ({ event, status: "unattributed" as const })));
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // storage unavailable: nothing to retire
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    retireLegacyQueue();
    setQueuedCount(readQueue().length);
    setFailedCount(readFailed().total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childId]);

  const enqueue = useMemo(() => {
    return (eventType: TabletEventType, payload: Record<string, unknown> = {}) => {
      if (!enabled) return;
      const nextEvent: PendingTabletEvent = {
        clientEventId: uuid(),
        eventType,
        payload,
        occurredAt: new Date().toISOString(),
      };
      const q = readQueue();
      q.unshift(nextEvent);
      writeQueue(q);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, childId]);

  /** One request to the ingest endpoint; its status, or null when there was no answer. */
  async function send(events: PendingTabletEvent[]): Promise<IngestStatus> {
    let body: unknown;
    try {
      body = api.tabletEvents.ingest.input.parse({
        childId,
        events: events.map((e) => ({
          clientEventId: e.clientEventId,
          eventType: e.eventType,
          payload: e.payload,
          occurredAt: e.occurredAt,
        })),
      });
    } catch (err) {
      if (err instanceof ZodError) return 400; // the server would refuse it the same way
      throw err;
    }
    try {
      await apiFetch(aacTabletEventsIngestPath(), {
        method: api.tabletEvents.ingest.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        // S5-1: never navigate from the child's tablet; an expired session only pauses sync.
        on401: "throw",
      });
      return 201;
    } catch (err) {
      return err instanceof ApiError ? err.status : null;
    }
  }

  async function flushOnce(options?: { ignoreBackoff?: boolean }): Promise<void> {
    if (!enabled) return;
    if (flushingRef.current) return;
    if (pausedForAuthRef.current) return;
    if (!options?.ignoreBackoff && Date.now() < nextAttemptAtRef.current) return;

    flushingRef.current = true;
    setSyncPending(true);
    try {
      // Oldest first, so an old tap is never starved by new ones (S5-1 review).
      const batch = oldestBatch(readQueue(), FLUSH_MAX_BATCH);
      if (batch.length === 0) return;
      const result = await deliverPending(batch, send);

      const done = new Set([...result.delivered, ...result.rejected.map((r) => r.event.clientEventId)]);
      if (done.size > 0) writeQueue(readQueue().filter((e) => !done.has(e.clientEventId)));
      recordFailed(result.rejected);

      if (result.stop === "auth") {
        setAuthPause(true);
      } else if (result.stop === "retry") {
        backoffMsRef.current = nextBackoffMs(backoffMsRef.current);
        nextAttemptAtRef.current = Date.now() + backoffMsRef.current;
        if (import.meta.env.DEV) console.warn("[tablet-events] delivery will retry in", backoffMsRef.current, "ms");
      } else {
        backoffMsRef.current = undefined;
        nextAttemptAtRef.current = 0;
      }
    } finally {
      flushingRef.current = false;
      setSyncPending(readQueue().length > 0);
    }
  }

  useEffect(() => {
    if (!enabled) return;

    const id = window.setInterval(() => {
      void flushOnce();
    }, 2000);

    // Coming back online or to the foreground (often after signing in again) resumes delivery now.
    const resume = () => {
      setAuthPause(false);
      backoffMsRef.current = undefined;
      nextAttemptAtRef.current = 0;
      void flushOnce();
    };
    window.addEventListener("online", resume);
    const onVisibility = () => {
      if (document.visibilityState === "visible") resume();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(id);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, childId]);

  return {
    enqueue,
    flushOnce,
    queuedCount,
    syncPending,
    pausedForAuth,
    failedCount,
    /** Kept for existing callers: delivery is paused until the session is valid again. */
    syncPaused: pausedForAuth,
  };
}
