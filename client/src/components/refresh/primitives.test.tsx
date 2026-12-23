import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MotionTierProvider } from "@/lib/motion/MotionTierContext";
import type { MotionTier } from "@/lib/motion/tier";
import { Button } from "@/components/ui/button";
import { TalkTile } from "./TalkTile";
import { SectionHeader } from "./SectionHeader";
import { EmptyState } from "./EmptyState";
import { ProgressSteps } from "./ProgressSteps";
import { Mascot } from "./Mascot";

const TIERS: MotionTier[] = ["calm", "standard", "lively"];
const at = (tier: MotionTier, ui: React.ReactElement) => render(<MotionTierProvider tier={tier}>{ui}</MotionTierProvider>);

describe.each(TIERS)("primitives at the %s tier", (tier) => {
  it("TalkTile calls its handler synchronously on the click that speaks, with no added delay", () => {
    const onActivate = vi.fn();
    at(tier, <TalkTile label="more" onActivate={onActivate} />);
    fireEvent.click(screen.getByRole("button", { name: "more" }));
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "more" })).toHaveClass("ui-pressable", "min-h-16", "min-w-16");
  });

  it("the Mascot animates only outside Calm, and is decorative unless labelled", () => {
    const { container } = at(tier, <Mascot pose="idle" />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("data-animated")).toBe(tier === "calm" ? "false" : "true");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
  });

  it("ProgressSteps announces the step in words, not only with colour", () => {
    at(tier, <ProgressSteps current={2} total={3} label="Set up" />);
    const bar = screen.getByRole("progressbar", { name: "Set up" });
    expect(bar).toHaveAttribute("aria-valuenow", "2");
    expect(bar).toHaveAttribute("aria-valuemax", "3");
    expect(screen.getByText("Step 2 of 3")).toBeInTheDocument();
    expect(bar.getAttribute("data-animated")).toBe(tier === "calm" ? "false" : "true");
  });

  it("EmptyState shows one sentence and one action", () => {
    const onAction = vi.fn();
    at(tier, <EmptyState message="Nothing logged yet." actionLabel="Log a moment" onAction={onAction} />);
    fireEvent.click(screen.getByRole("button", { name: "Log a moment" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Nothing logged yet.")).toBeInTheDocument();
  });

  it("SectionHeader renders a heading and one line", () => {
    at(tier, <SectionHeader title="Talk" description="Words your child can say." />);
    expect(screen.getByRole("heading", { name: "Talk" })).toBeInTheDocument();
    expect(screen.getByText("Words your child can say.")).toBeInTheDocument();
  });
});

describe("Button pressable variant", () => {
  it("uses the pressable edge and a 64px tablet size", () => {
    render(<Button variant="pressable" size="tablet">Go</Button>);
    expect(screen.getByRole("button", { name: "Go" })).toHaveClass("ui-pressable", "min-h-16");
  });
});

describe("tier outside a provider", () => {
  it("defaults to Standard", () => {
    const { container } = render(<Mascot pose="rest" />);
    expect(container.querySelector("svg")!.getAttribute("data-animated")).toBe("true");
  });
});
