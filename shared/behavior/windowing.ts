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
 * B1 window semantics (Behavior Intelligence Engine)
 *
 * Fixed calendar window — default 28 days ending at `now`:
 * - Main analysis window: [windowStartMs, nowMs] inclusive at `now`
 * - Recent trend half: [recentStartMs, nowMs) — half-open at recentStartMs
 * - Prior trend half: [priorStartMs, recentStartMs) — compares recent vs prior rate deltas
 *
 * Session-based windows (per therapy session boundaries) are deferred to Phase D.
 * Crisis detection uses the same window bounds but independent signal snapshots.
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
