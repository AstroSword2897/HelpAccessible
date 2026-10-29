/** READY-1 §4.1: a burst of Talk successes becomes one adaptive event; nothing is lost and order is kept. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COALESCE_WINDOW_MS, createSuccessCoalescer, MAX_PER_EVENT } from "./adaptiveSuccessCoalescer";

describe("createSuccessCoalescer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sends a burst as one event with its count when the window ends", () => {
    const send = vi.fn();
    const c = createSuccessCoalescer(send);
    c.add("aac");
    c.add("aac");
    c.add("aac");
    vi.advanceTimersByTime(COALESCE_WINDOW_MS - 1);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(send.mock.calls).toEqual([["aac", 3]]);
  });

  it("sends at the size limit without waiting, then starts a new group", () => {
    const send = vi.fn();
    const c = createSuccessCoalescer(send);
    for (let i = 0; i < MAX_PER_EVENT + 2; i++) c.add("aac");
    expect(send.mock.calls).toEqual([["aac", MAX_PER_EVENT]]);
    vi.advanceTimersByTime(COALESCE_WINDOW_MS);
    expect(send.mock.calls).toEqual([["aac", MAX_PER_EVENT], ["aac", 2]]);
  });

  it("flush sends the pending group at once, and again only when there is something new", () => {
    const send = vi.fn();
    const c = createSuccessCoalescer(send);
    c.add("aac");
    c.add("aac");
    c.flush();
    c.flush();
    expect(send.mock.calls).toEqual([["aac", 2]]);
    vi.advanceTimersByTime(COALESCE_WINDOW_MS);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("a change of modality closes the group first, so every success is counted under its own", () => {
    const send = vi.fn();
    const c = createSuccessCoalescer(send);
    c.add("aac");
    c.add("voice");
    c.add("voice");
    c.flush();
    expect(send.mock.calls).toEqual([
      ["aac", 1],
      ["voice", 2],
    ]);
  });

  it("every success is sent exactly once across groups", () => {
    const send = vi.fn();
    const c = createSuccessCoalescer(send);
    for (let i = 0; i < 57; i++) {
      c.add("aac");
      if (i % 9 === 0) vi.advanceTimersByTime(COALESCE_WINDOW_MS);
    }
    c.flush();
    expect(send.mock.calls.reduce((n, [, count]) => n + (count as number), 0)).toBe(57);
  });
});
