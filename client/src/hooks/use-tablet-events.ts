import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";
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
  const flushingRef = useRef(false);

  const enabled = childId != null;

  const readQueue = () => {
    if (typeof window === "undefined") return [] as PendingTabletEvent[];
    return safeParseQueue(window.localStorage.getItem(STORAGE_KEY));
  };

  const writeQueue = (next: PendingTabletEvent[]) => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next.slice(0, MAX_QUEUE)));
    setQueuedCount(next.length);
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
    flushingRef.current = true;
    try {
      const q = readQueue();
      if (q.length === 0) return;
      const batch = q.slice(0, FLUSH_MAX_BATCH);

      // Convert occurredAt back to Date for zod/drizzle date schema.
      const events = batch.map((e) => ({
        clientEventId: e.clientEventId,
        eventType: e.eventType,
        payload: e.payload,
        occurredAt: new Date(e.occurredAt),
      }));

      await apiFetch(api.tabletEvents.ingest.path, {
        method: api.tabletEvents.ingest.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ childId, events }),
        on401: "redirect",
      });

      // Remove sent batch (server dedupes by clientEventId, but we don't want endless resends).
      const remaining = q.slice(batch.length);
      writeQueue(remaining);
    } finally {
      flushingRef.current = false;
    }
  }

  useEffect(() => {
    if (!enabled) return;

    // Periodic flush
    const id = window.setInterval(() => {
      void flushOnce();
    }, 2000);

    // Flush on regain network
    const onOnline = () => void flushOnce();
    window.addEventListener("online", onOnline);

    // Flush when tab becomes visible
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
  };
}

