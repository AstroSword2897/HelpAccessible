/**
 * READY-1 §4.1 (docs/backlog/READY-1-blm-adaptive-readiness.md): groups a burst of Talk successes into one
 * COMMUNICATION_SUCCEEDED event with a `count`, so a burst writes one adaptive transition instead of one per tap.
 * The reducer applies `count` successes in a row, so the state is the same. Every tap is still recorded as its own
 * `communication_tap`; only the adaptive event is grouped.
 *
 * A group is sent when it is COALESCE_WINDOW_MS old, when it reaches MAX_PER_EVENT, when the modality changes, and
 * whenever the caller flushes (before any other adaptive event, on page hide, on a change of child).
 */

export type SuccessModality = "aac" | "voice";

/** How long the first success of a group waits for others. */
export const COALESCE_WINDOW_MS = 3_000;
/** Most successes in one event (the server accepts up to 50). */
export const MAX_PER_EVENT = 20;

export type SuccessCoalescer = {
  add(modality: SuccessModality): void;
  /** Sends the pending group now, if any. Synchronous: the send is issued before flush returns. */
  flush(): void;
};

type Timers = {
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
};

const defaultTimers: Timers = {
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createSuccessCoalescer(
  send: (modality: SuccessModality, count: number) => void,
  timers: Timers = defaultTimers,
): SuccessCoalescer {
  let pending: { modality: SuccessModality; count: number; timer: unknown } | null = null;

  function flush() {
    if (!pending) return;
    const { modality, count, timer } = pending;
    pending = null;
    timers.clearTimer(timer);
    send(modality, count);
  }

  function add(modality: SuccessModality) {
    if (pending && pending.modality !== modality) flush();
    if (!pending) {
      pending = { modality, count: 0, timer: timers.setTimer(flush, COALESCE_WINDOW_MS) };
    }
    pending.count += 1;
    if (pending.count >= MAX_PER_EVENT) flush();
  }

  return { add, flush };
}
