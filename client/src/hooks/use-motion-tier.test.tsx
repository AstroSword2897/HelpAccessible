import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  reduced: false,
  theme: "playful" as string | undefined,
  uiRefresh: true,
  learnAndPlay: true,
  settings: { data: undefined as unknown, isError: false },
  settingsChildIds: [] as Array<number | null>,
}));

vi.mock("@/hooks/use-prefers-reduced-motion", () => ({ usePrefersReducedMotion: () => state.reduced }));
vi.mock("@/hooks/use-active-child", () => ({ useActiveChild: () => ({ activeChildId: 7 }) }));
vi.mock("@/hooks/use-child-profile", () => ({ useChildProfile: () => ({ data: state.theme ? { theme: state.theme } : undefined }) }));
vi.mock("@/hooks/use-playtime-settings", () => ({
  usePlaytimeSettings: (childId: number | null) => {
    state.settingsChildIds.push(childId);
    return childId == null ? { data: undefined, isError: false } : state.settings;
  },
}));
vi.mock("@/lib/uiRefreshFlag", () => ({ isUiRefreshEnabled: () => state.uiRefresh }));
vi.mock("@/lib/learn-and-play/featureFlag", () => ({ isLearnAndPlayUiEnabled: () => state.learnAndPlay }));

import { useMotionTier } from "./use-motion-tier";

beforeEach(() => {
  Object.assign(state, { reduced: false, theme: "playful", uiRefresh: true, learnAndPlay: true, settingsChildIds: [] });
  state.settings = { data: undefined, isError: false };
});

describe("useMotionTier", () => {
  it("reads Playtime sensoryIntensity when both flags are on", () => {
    state.settings = { data: { sensoryIntensity: "high" }, isError: false };
    expect(renderHook(() => useMotionTier()).result.current).toBe("lively");
    expect(state.settingsChildIds).toContain(7);
  });

  it("never asks for Playtime settings when uiRefresh or Playtime is off", () => {
    state.settings = { data: { sensoryIntensity: "high" }, isError: false };
    state.uiRefresh = false;
    expect(renderHook(() => useMotionTier()).result.current).toBe("standard");
    state.uiRefresh = true;
    state.learnAndPlay = false;
    expect(renderHook(() => useMotionTier()).result.current).toBe("standard");
    expect(state.settingsChildIds.every((id) => id === null)).toBe(true);
  });

  it("a Playtime settings error falls back to Standard without throwing", () => {
    state.settings = { data: undefined, isError: true };
    expect(renderHook(() => useMotionTier()).result.current).toBe("standard");
  });

  it("reduced motion, Quiet Mode and a calm theme each force Calm", () => {
    state.settings = { data: { sensoryIntensity: "high" }, isError: false };
    state.reduced = true;
    expect(renderHook(() => useMotionTier()).result.current).toBe("calm");
    state.reduced = false;
    expect(renderHook(() => useMotionTier({ quietMode: true })).result.current).toBe("calm");
    state.theme = "calm";
    expect(renderHook(() => useMotionTier()).result.current).toBe("calm");
  });
});
