// V1-6 §3.1 (docs/backlog/V1-6-talk-tap-gap-stop-choices-spelling.md): one shared 2.5 s gap between covered presses.
import { describe, expect, it } from "vitest";
import { createTalkTapGap, skipsTapGap, TALK_TAP_GAP_MS } from "./talkTapGap";

function clock(start = 10_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("talkTapGap", () => {
  it("is 2.5 seconds (owner decision 2026-12-21)", () => {
    expect(TALK_TAP_GAP_MS).toBe(2500);
  });

  it("accepts the first press, refuses one at 2,499 ms and accepts one at 2,500 ms", () => {
    const c = clock();
    const gap = createTalkTapGap(c.now);
    expect(gap.tryPress()).toBe(true);
    c.advance(2499);
    expect(gap.tryPress()).toBe(false);
    c.advance(1);
    expect(gap.tryPress()).toBe(true);
  });

  it("a refused press does not restart the gap", () => {
    const c = clock();
    const gap = createTalkTapGap(c.now);
    gap.tryPress();
    c.advance(2000);
    expect(gap.tryPress()).toBe(false);
    c.advance(500);
    expect(gap.tryPress()).toBe(true);
  });

  it("reports the time left, and 0 when no gap runs", () => {
    const c = clock();
    const gap = createTalkTapGap(c.now);
    expect(gap.remainingMs()).toBe(0);
    gap.tryPress();
    c.advance(1000);
    expect(gap.remainingMs()).toBe(1500);
    c.advance(5000);
    expect(gap.remainingMs()).toBe(0);
  });

  // V1-16 (owner 2026-12-23): Help and Stop skip the shared gap.
  it("skipsTapGap is true only for help and stop", () => {
    expect(["help", "stop"].map(skipsTapGap)).toEqual([true, true]);
    expect(["no", "break", "all_done", "more_time", "tv-on", "not-safe", ""].map(skipsTapGap)).toEqual(Array(7).fill(false));
  });

  it("startNow starts the gap even without a check", () => {
    let t = 0;
    const gap = createTalkTapGap(() => t);
    gap.startNow();
    t = 2499;
    expect(gap.tryPress()).toBe(false);
    t = 2500;
    expect(gap.tryPress()).toBe(true);
  });
});
