import { toMs } from "./normalize";

const MS_DAY = 24 * 60 * 60 * 1000;

export type SkippedEvent = {
  source: "abc" | "tablet";
  eventId: number | string;
  reason: "invalid_timestamp";
  rawOccurredAt: unknown;
};

export type WindowBounds = {
  windowStartMs: number;
  nowMs: number;
  /** Half-open recent sub-window: [recentStartMs, nowMs) */
  recentStartMs: number;
  /** Half-open prior sub-window: [priorStartMs, recentStartMs) */
  priorStartMs: number;
};

/**
 * Window semantics for trend and main analysis windows:
 * - Main window: [windowStartMs, nowMs] (inclusive end for "as of now")
 * - Recent trend: [recentStartMs, nowMs) — events exactly at recentStartMs fall in recent
 * - Prior trend: [priorStartMs, recentStartMs)
 */
export function computeWindowBounds(windowDays: number, now: Date): WindowBounds {
  const nowMs = now.getTime();
  const windowStartMs = nowMs - windowDays * MS_DAY;
  const recentStartMs = nowMs - windowDays * MS_DAY;
  const priorStartMs = nowMs - 2 * windowDays * MS_DAY;
  return { windowStartMs, nowMs, recentStartMs, priorStartMs };
}

export function inHalfOpenInterval(ms: number, startMs: number, endMs: number): boolean {
  return ms >= startMs && ms < endMs;
}

export function partitionEventsByWindow<
  T extends { occurredAt: unknown; id?: number; clientEventId?: string },
>(events: T[], windowStartMs: number, nowMs: number, source: "abc" | "tablet"): {
  inWindow: T[];
  skipped: SkippedEvent[];
} {
  const inWindow: T[] = [];
  const skipped: SkippedEvent[] = [];

  for (const event of events) {
    const ms = toMs(event.occurredAt);
    if (ms == null) {
      skipped.push({
        source,
        eventId: event.id ?? event.clientEventId ?? "unknown",
        reason: "invalid_timestamp",
        rawOccurredAt: event.occurredAt,
      });
      continue;
    }
    if (ms >= windowStartMs && ms <= nowMs) {
      inWindow.push(event);
    }
  }

  return { inWindow, skipped };
}

export { MS_DAY };
