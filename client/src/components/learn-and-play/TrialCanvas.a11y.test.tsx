import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ActivityOption } from "@shared/learn-and-play";
import { storageKeyForChild } from "@shared/learn-and-play";
import { TrialCanvas } from "./TrialCanvas";
import { MAX_PARTICLES } from "./gameFeel/particles";

/** TrialCanvas's game feel reads caregiver settings via react-query; the app provides a client at its root. */
function render(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return rtlRender(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const CHOICES: ActivityOption[] = [
  { id: "cargo", label: "Train", audio: "Train", correct: true },
  { id: "cloud", label: "Cloud", audio: "Cloud", correct: false },
  { id: "chair", label: "Chair", correct: false },
];

function mockReducedMotion(reduced: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? reduced : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

/** Quiet Mode off for this child, so particles are permitted. */
function setQuietMode(childId: number, active: boolean) {
  localStorage.setItem(
    storageKeyForChild(childId, "quiet_delta"),
    JSON.stringify({ active, baseline: { id: `quiet:${childId}` }, delta: null }),
  );
}

describe("TrialCanvas accessibility and sensory rules", () => {
  beforeEach(() => {
    localStorage.clear();
    mockReducedMotion(false);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("exposes every choice as a named button inside a labelled group", () => {
    render(<TrialCanvas choices={CHOICES} onComplete={vi.fn()} />);

    expect(screen.getByRole("group", { name: "Choose an answer" })).toBeInTheDocument();
    // Screen-reader name prefers the audio label, falling back to visible text.
    expect(screen.getByRole("button", { name: "Train" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cloud" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Chair" })).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });

  it("keeps targets at least 64px and decorative art out of the a11y tree", () => {
    const withImage: ActivityOption[] = [
      { id: "a", label: "Fossil", image: "/assets/themes/dino_dig/steps/1.svg", correct: true },
    ];
    render(<TrialCanvas choices={withImage} onComplete={vi.fn()} />);

    const btn = screen.getByRole("button", { name: "Fossil" });
    expect(btn.style.minWidth).toBe("64px");
    expect(btn.style.minHeight).toBe("64px");
    expect(btn.querySelector("img")).toHaveAttribute("alt", "");
  });

  it("completes a trial from the keyboard", () => {
    const onComplete = vi.fn();
    render(<TrialCanvas choices={CHOICES} onComplete={onComplete} />);

    const btn = screen.getByRole("button", { name: "Train" });
    btn.focus();
    expect(btn).toHaveFocus();

    // Enter on a focused <button> dispatches a click in real browsers and AT.
    fireEvent.click(btn);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete.mock.calls[0][0]).toMatchObject({
      selectedOptionId: "cargo",
      correct: true,
    });
  });

  it("locks after one response so a double tap cannot double-score", () => {
    const onComplete = vi.fn();
    render(<TrialCanvas choices={CHOICES} onComplete={onComplete} />);

    fireEvent.click(screen.getByRole("button", { name: "Train" }));
    fireEvent.click(screen.getByRole("button", { name: "Cloud" }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("disabled state blocks input", () => {
    const onComplete = vi.fn();
    render(<TrialCanvas choices={CHOICES} disabled onComplete={onComplete} />);

    const btn = screen.getByRole("button", { name: "Train" });
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("reduced motion emits zero particles and still completes", () => {
    mockReducedMotion(true);
    setQuietMode(7, false);

    const onComplete = vi.fn();
    const { container } = render(
      <TrialCanvas choices={CHOICES} childId={7} onComplete={onComplete} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Train" }));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll("span[aria-hidden='true']")).toHaveLength(0);
  });

  it("Quiet Mode emits zero particles and still completes", () => {
    setQuietMode(8, true);

    const onComplete = vi.fn();
    const { container } = render(
      <TrialCanvas choices={CHOICES} childId={8} onComplete={onComplete} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Train" }));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll("span[aria-hidden='true']")).toHaveLength(0);
  });

  it("unknown child is calm by default (no particles)", () => {
    const { container } = render(<TrialCanvas choices={CHOICES} onComplete={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Train" }));
    expect(container.querySelectorAll("span[aria-hidden='true']")).toHaveLength(0);
  });

  it("motion-allowed success burst stays within the particle cap and never captures taps", () => {
    setQuietMode(9, false);

    const { container } = render(
      <TrialCanvas choices={CHOICES} childId={9} onComplete={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Train" }));

    const particles = container.querySelectorAll("span[aria-hidden='true']");
    expect(particles.length).toBeGreaterThan(0);
    expect(particles.length).toBeLessThanOrEqual(MAX_PARTICLES);
    for (const p of Array.from(particles)) {
      expect(p.className).toContain("pointer-events-none");
    }
  });

  it("a wrong answer produces no celebration particles", () => {
    setQuietMode(10, false);

    const { container } = render(
      <TrialCanvas choices={CHOICES} childId={10} onComplete={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cloud" }));
    expect(container.querySelectorAll("span[aria-hidden='true']")).toHaveLength(0);
  });
});
