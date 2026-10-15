/**
 * Acknowledgement rules for queued tablet events: Talk taps, mode changes, support requests
 * (S5-1; docs/backlog/S5-1-tablet-event-queue-ack-rules.md §2). Pure, so every rule is unit-tested;
 * hooks/use-tablet-events.ts owns storage and timers.
 */
import type { TabletEventType } from "@shared/schema";

export type PendingTabletEvent = {
  clientEventId: string;
  eventType: TabletEventType;
  payload: Record<string, unknown>;
  occurredAt: string; // ISO for durable local storage
};

/** An HTTP status, or null when the request never got an answer (offline, timeout). */
export type IngestStatus = number | null;
export type IngestClass = "delivered" | "auth" | "rejected" | "retry";

const REJECTED = new Set([400, 404, 409, 413, 422]);

export function classifyIngestStatus(status: IngestStatus): IngestClass {
  if (status === null) return "retry";
  if (status >= 200 && status < 300) return "delivered";
  if (status === 401 || status === 403) return "auth";
  if (REJECTED.has(status)) return "rejected";
  return "retry"; // 408, 410, 429, 5xx and anything unexpected: keep and try later
}

export type RejectedEvent = { event: PendingTabletEvent; status: number };
export type DeliveryResult = {
  /** clientEventIds the server accepted (or had already). */
  delivered: string[];
  rejected: RejectedEvent[];
  /** Why delivery stopped early, if it did; undelivered events stay queued. */
  stop: "auth" | "retry" | null;
};

/** Sends a batch; if the server rejects it, sends its events one at a time to find the bad ones. */
export async function deliverPending(
  batch: PendingTabletEvent[],
  send: (events: PendingTabletEvent[]) => Promise<IngestStatus>,
): Promise<DeliveryResult> {
  const result: DeliveryResult = { delivered: [], rejected: [], stop: null };
  if (batch.length === 0) return result;
  const status = await send(batch);
  const kind = classifyIngestStatus(status);
  if (kind === "delivered") return { ...result, delivered: batch.map((e) => e.clientEventId) };
  if (kind === "auth" || kind === "retry") return { ...result, stop: kind };
  if (batch.length === 1) return { ...result, rejected: [{ event: batch[0], status: status as number }] };
  for (const event of batch) {
    const single = await send([event]);
    const k = classifyIngestStatus(single);
    if (k === "delivered") result.delivered.push(event.clientEventId);
    else if (k === "rejected") result.rejected.push({ event, status: single as number });
    else return { ...result, stop: k };
  }
  return result;
}

/**
 * The next batch to send: the oldest `size` events, oldest first. The queue is stored newest first
 * (devices already hold it that way), so delivery reads it from the end; first in, first out means
 * an old tap is never starved by new ones, and it goes before capacity could evict it.
 */
export function oldestBatch(queue: PendingTabletEvent[], size: number): PendingTabletEvent[] {
  return queue.slice(-size).reverse();
}

/** The queue is newest first; anything past `max` is the oldest and leaves the queue. */
export function enforceCapacity(
  queue: PendingTabletEvent[],
  max: number,
): { queue: PendingTabletEvent[]; overflow: PendingTabletEvent[] } {
  return { queue: queue.slice(0, max), overflow: queue.slice(max) };
}

/** An HTTP status the server refused with, "overflow" (capacity), or "unattributed" (no owning child). */
export type FailedStatus = number | "overflow" | "unattributed";
export type FailedTabletEvent = { event: PendingTabletEvent; status: FailedStatus; failedAt: string };
export type FailedStore = { total: number; entries: FailedTabletEvent[] };

/** Counts every failure; keeps the newest `maxKept` entries for diagnostics. */
export function appendFailed(
  store: FailedStore,
  added: { event: PendingTabletEvent; status: FailedStatus }[],
  maxKept: number,
  now: string,
): FailedStore {
  const fresh = added.map((a) => ({ ...a, failedAt: now })).reverse();
  return { total: store.total + added.length, entries: [...fresh, ...store.entries].slice(0, maxKept) };
}

export const MIN_BACKOFF_MS = 2_000;
export const MAX_BACKOFF_MS = 60_000;

export function nextBackoffMs(previous?: number): number {
  if (previous == null) return MIN_BACKOFF_MS;
  return Math.min(MAX_BACKOFF_MS, Math.max(MIN_BACKOFF_MS, previous * 2));
}
