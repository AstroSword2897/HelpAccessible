import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useActionCooldown } from "./use-action-cooldown";

describe("useActionCooldown", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs the first trigger and ignores rapid double-trigger within 1s", () => {
    const { result } = renderHook(() => useActionCooldown(1000));
    const fn = vi.fn();

    act(() => {
      result.current.trigger(fn);
      result.current.trigger(fn);
      result.current.trigger(fn);
    });

    expect(fn).toHaveBeenCalledTimes(1);
    expect(result.current.coolingDown).toBe(true);
  });

  it("allows another trigger after cooldown elapses", () => {
    const { result } = renderHook(() => useActionCooldown(1000));
    const fn = vi.fn();

    act(() => {
      result.current.trigger(fn);
    });
    expect(fn).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    act(() => {
      result.current.trigger(fn);
    });
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
