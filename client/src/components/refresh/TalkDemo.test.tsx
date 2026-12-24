import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MotionTierProvider } from "@/lib/motion/MotionTierContext";
import { TalkDemo, TALK_DEMO_STEP_MS } from "./TalkDemo";

afterEach(() => vi.useRealTimers());

const pressed = (c: HTMLElement) => Array.from(c.querySelectorAll("[data-demo-tile]")).map((t) => t.classList.contains("is-pressed"));

describe("TalkDemo (front door product picture)", () => {
  it("is decorative: hidden from assistive tech and nothing in it is focusable", () => {
    const { container } = render(<TalkDemo />);
    const root = container.firstElementChild!;
    expect(root.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelectorAll("button, a, [tabindex]").length).toBe(0);
  });

  it("plays one pass of three presses in Standard, then stops (no loop)", () => {
    vi.useFakeTimers();
    const { container } = render(<MotionTierProvider tier="standard"><TalkDemo /></MotionTierProvider>);
    const seen: boolean[][] = [];
    for (let i = 0; i < 8; i += 1) {
      act(() => { vi.advanceTimersByTime(TALK_DEMO_STEP_MS); });
      seen.push(pressed(container));
    }
    const presses = seen.filter((s) => s.some(Boolean)).length;
    expect(presses).toBe(3);
    expect(seen.at(-1)!.some(Boolean)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is still in Calm: no presses and no timers", () => {
    vi.useFakeTimers();
    const { container } = render(<MotionTierProvider tier="calm"><TalkDemo /></MotionTierProvider>);
    act(() => { vi.advanceTimersByTime(TALK_DEMO_STEP_MS * 6); });
    expect(pressed(container).some(Boolean)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
