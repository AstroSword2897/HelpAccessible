import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@shared/routes";
import { apiFetch, ApiError } from "@/lib/apiFetch";
import { aacTabletEventsIngestPath } from "@/lib/aac/viaService";
import type { TabletEventType } from "@shared/schema";

type PendingTabletEvent = {
  clientEventId: string;
  eventType: TabletEventType;
  payload: Record<string, unknown>;
  occurredAt: string; // ISO for durable local storage
};

const STORAGE_KEY = "auxel_tablet_event_queue_v1";
const MAX_QUEUE = 300;
const FLUSH_MAX_BATCH = 25;
const MAX_FLUSH_FAILURES = 8;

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

function uuid(): string {
  return globalThis.crypto?.randomUUID?.() ?? `evt-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function useTabletEvents(childId: number | null) {
  const [queuedCount, setQueuedCount] = useState(0);
  const [syncPending, setSyncPending] = useState(false);
  /** True when uploads have stopped (403 or repeated failures) — events stay queued locally. */
  const [syncPaused, setSyncPaused] = useState(false);
  const flushingRef = useRef(false);
  const flushFailuresRef = useRef(0);

  const enabled = childId != null;

  const readQueue = () => {
    if (typeof window === "undefined") return [] as PendingTabletEvent[];
    try {
      return safeParseQueue(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      return [] as PendingTabletEvent[];
    }
  };

  const writeQueue = (next: PendingTabletEvent[]) => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next.slice(0, MAX_QUEUE)));
      setQueuedCount(next.length);
    } catch {
      // localStorage unavailable in restricted browsers (e.g. Safari private mode)
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    setQueuedCount(readQueue().length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  }, [enabled]);

  async function flushOnce(): Promise<void> {
    if (!enabled) return;
    if (flushingRef.current) return;
    if (flushFailuresRef.current >= MAX_FLUSH_FAILURES) return;

    flushingRef.current = true;
    setSyncPending(true);
    try {
      const q = readQueue();
      if (q.length === 0) return;
      const batch = q.slice(0, FLUSH_MAX_BATCH);

      const body = api.tabletEvents.ingest.input.parse({
        childId,
        events: batch.map((e) => ({
          clientEventId: e.clientEventId,
          eventType: e.eventType,
          payload: e.payload,
          occurredAt: e.occurredAt,
        })),
      });

      await apiFetch(aacTabletEventsIngestPath(), {
        method: api.tabletEvents.ingest.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        on401: "redirect",
      });

      flushFailuresRef.current = 0;
      setSyncPaused(false);
      const remaining = q.slice(batch.length);
      writeQueue(remaining);
    } catch (err) {
      // 403 is not transient (wrong child / child-mode lock): stop retrying instead of
      // burning the retry budget, and report the pause rather than failing silently.
      const forbidden = err instanceof ApiError && err.status === 403;
      flushFailuresRef.current = forbidden ? MAX_FLUSH_FAILURES : flushFailuresRef.current + 1;
      if (flushFailuresRef.current >= MAX_FLUSH_FAILURES) setSyncPaused(true);
      const message = err instanceof ApiError ? err.message : "Tablet sync failed";
      if (import.meta.env.DEV) {
        console.warn("[tablet-events] flush failed:", message);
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

    const onOnline = () => {
      flushFailuresRef.current = 0;
      void flushOnce();
    };
    window.addEventListener("online", onOnline);

    const onVisibility = () => {
      if (document.visibilityState === "visible") void flushOnce();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(id);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, childId]);

  return {
    enqueue,
    flushOnce,
    queuedCount,
    syncPending,
    syncPaused,
  };
}
