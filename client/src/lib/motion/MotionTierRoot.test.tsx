import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ tier: "lively" as "calm" | "standard" | "lively", uiRefresh: true }));
vi.mock("@/hooks/use-motion-tier", () => ({ useMotionTier: () => state.tier }));
vi.mock("@/lib/uiRefreshFlag", () => ({ isUiRefreshEnabled: () => state.uiRefresh }));

import { MotionTierRoot } from "./MotionTierRoot";
import { useTier } from "./MotionTierContext";

function Probe() {
  return <span>{useTier()}</span>;
}
const classes = () => ["tier-calm", "tier-standard", "tier-lively"].filter((c) => document.documentElement.classList.contains(c));

afterEach(() => {
  document.documentElement.classList.remove("tier-calm", "tier-standard", "tier-lively");
  state.uiRefresh = true;
});

describe("MotionTierRoot", () => {
  it("with uiRefresh on, sets exactly one tier class on <html> and provides the tier", () => {
    state.tier = "lively";
    const { rerender } = render(<MotionTierRoot><Probe /></MotionTierRoot>);
    expect(classes()).toEqual(["tier-lively"]);
    expect(screen.getByText("lively")).toBeInTheDocument();
    state.tier = "calm";
    rerender(<MotionTierRoot><Probe /></MotionTierRoot>);
    expect(classes()).toEqual(["tier-calm"]);
  });

  it("with uiRefresh off, sets no tier class and provides Standard, so rendering is unchanged", () => {
    state.uiRefresh = false;
    state.tier = "lively";
    document.documentElement.classList.add("tier-lively");
    render(<MotionTierRoot><Probe /></MotionTierRoot>);
    expect(classes()).toEqual([]);
    expect(screen.getByText("standard")).toBeInTheDocument();
  });
});
