/**
 * V1-6 §3.1 (docs/backlog/V1-6-talk-tap-gap-stop-choices-spelling.md): one shared gap between presses of the covered
 * Talk buttons (board tiles and support words). Letters, Space, Clear, Speak and the crisis tile are never passed
 * through this gate. Pure, so the rule is tested without rendering.
 */

/** Owner decision 2026-12-21: two and a half seconds between covered presses. */
export const TALK_TAP_GAP_MS = 2500;

/** V1-16 (owner 2026-12-23): Help and Stop are never held back by the shared gap; each has its own repeat guard. */
const SKIPS_TAP_GAP: ReadonlySet<string> = new Set(["help", "stop"]);

export function skipsTapGap(id: string): boolean {
  return SKIPS_TAP_GAP.has(id);
}

export type TalkTapGap = {
  /** True and starts the gap when no gap is running; false (and no change) while it runs. */
  tryPress: () => boolean;
  /** Starts (or restarts) the gap without the check: a Help or Stop press still makes the other buttons wait. */
  startNow: () => void;
  /** Milliseconds left in the running gap, or 0. */
  remainingMs: () => number;
};

export function createTalkTapGap(now: () => number = Date.now, gapMs: number = TALK_TAP_GAP_MS): TalkTapGap {
  let lastAcceptedMs: number | null = null;

  function remainingMs(): number {
    if (lastAcceptedMs == null) return 0;
    return Math.max(0, gapMs - (now() - lastAcceptedMs));
  }

  function tryPress(): boolean {
    if (remainingMs() > 0) return false;
    lastAcceptedMs = now();
    return true;
  }

  function startNow(): void {
    lastAcceptedMs = now();
  }

  return { tryPress, startNow, remainingMs };
}
