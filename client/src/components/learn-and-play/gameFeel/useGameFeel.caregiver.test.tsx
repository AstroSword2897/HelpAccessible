/**
 * AU-PLAY-02 slice 1b — RH2: `useGameFeel(childId)` honours caregiver Playtime settings
 * delivered by the child-view (GET /api/playtime/settings/child-view).
 *
 * - reducedMotion = OS prefers-reduced-motion OR caregiver reducedMotion
 * - particlesAllowed = false when reducedMotion, Quiet Mode, or caregiver sensoryIntensity "calm"
 * - maxParticles = 0 when particles are not allowed
 * - soundEnabled = caregiver soundEnabled (true while loading / no data)
 * - before the child-view loads (or when it 404s / errors) behave exactly as today
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { storageKeyForChild } from "@shared/learn-and-play";
import { server } from "../../../../../test/setup";
import { useGameFeel } from "./useGameFeel";
import { MAX_PARTICLES } from "./particles";
import { choiceVariants, reducedChoiceVariants } from "./motion";

const CHILD_VIEW_PATH = "/api/playtime/settings/child-view";
const CHILD_ID = 1;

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

function setQuietMode(childId: number, active: boolean) {
  localStorage.setItem(
    storageKeyForChild(childId, "quiet_delta"),
    JSON.stringify({ active, baseline: { id: `quiet:${childId}` }, delta: null }),
  );
}

function childView(overrides: Record<string, unknown> = {}) {
  return {
    childId: CHILD_ID,
    allowedDomainIds: null,
    sensoryIntensity: "standard",
    reducedMotion: false,
    soundEnabled: true,
    requiredSubdomainIds: [],
    ...overrides,
  };
}

/** Serves a child-view and counts how many times it was served. */
function serveChildView(body: Record<string, unknown> | null, status = 200) {
  const state = { hits: 0 };
  server.use(
    http.get(CHILD_VIEW_PATH, () => {
      state.hits += 1;
      return HttpResponse.json(body ?? { message: "x" }, { status });
    }),
  );
  return state;
}

let releasePending: (() => void) | null = null;

/** A child-view request that does not resolve until the test ends (loading state). */
function serveChildViewPending() {
  const state = { hits: 0 };
  const gate = new Promise<void>((resolve) => {
    releasePending = resolve;
  });
  server.use(
    http.get(CHILD_VIEW_PATH, async () => {
      state.hits += 1;
      await gate;
      return HttpResponse.json({ message: "late" }, { status: 404 });
    }),
  );
  return state;
}

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

/** Wait until the child-view request was served, then let react-query settle. */
async function settleAfter(state: { hits: number }) {
  await waitFor(() => expect(state.hits).toBeGreaterThan(0));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
}

describe("RH2: useGameFeel honours caregiver Playtime settings", () => {
  beforeEach(() => {
    localStorage.clear();
    mockReducedMotion(false);
    setQuietMode(CHILD_ID, false);
  });
  afterEach(() => {
    releasePending?.();
    releasePending = null;
    vi.unstubAllGlobals();
  });

  it("RH2: caregiver reducedMotion=true turns reduced motion on even when the OS does not prefer it", async () => {
    serveChildView(childView({ reducedMotion: true }));
    const { result } = renderHook(() => useGameFeel(CHILD_ID), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.reducedMotion).toBe(true));
    expect(result.current.particlesAllowed).toBe(false);
    expect(result.current.maxParticles).toBe(0);
    expect(result.current.createBurst(10)).toHaveLength(0);
    expect(result.current.variants).toEqual(reducedChoiceVariants);
  });

  it("RH2: OS reduced-motion pref alone (caregiver reducedMotion=false) still reduces motion", async () => {
    mockReducedMotion(true);
    const served = serveChildView(childView({ reducedMotion: false }));
    const { result } = renderHook(() => useGameFeel(CHILD_ID), { wrapper: wrapper() });

    await settleAfter(served);
    expect(result.current.reducedMotion).toBe(true);
    expect(result.current.particlesAllowed).toBe(false);
    expect(result.current.maxParticles).toBe(0);
  });

  it("RH2: OS pref and caregiver flag both on → reduced motion (no double-negation)", async () => {
    mockReducedMotion(true);
    const served = serveChildView(childView({ reducedMotion: true }));
    const { result } = renderHook(() => useGameFeel(CHILD_ID), { wrapper: wrapper() });

    await settleAfter(served);
    expect(result.current.reducedMotion).toBe(true);
    expect(result.current.maxParticles).toBe(0);
  });

  it("RH2: caregiver sensoryIntensity 'calm' disables particles without forcing reduced motion", async () => {
    serveChildView(childView({ sensoryIntensity: "calm" }));
    const { result } = renderHook(() => useGameFeel(CHILD_ID), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.particlesAllowed).toBe(false));
    expect(result.current.maxParticles).toBe(0);
    expect(result.current.createBurst(10)).toHaveLength(0);
    expect(result.current.reducedMotion).toBe(false);
  });

  it("RH2: permissive caregiver settings (standard, motion on, Quiet Mode off) keep particles at full cap", async () => {
    const served = serveChildView(childView({ sensoryIntensity: "standard" }));
    const { result } = renderHook(() => useGameFeel(CHILD_ID), { wrapper: wrapper() });

    await settleAfter(served);
    expect(result.current.reducedMotion).toBe(false);
    expect(result.current.particlesAllowed).toBe(true);
    expect(result.current.maxParticles).toBe(MAX_PARTICLES);
    expect(result.current.variants).toEqual(choiceVariants);
    expect(result.current.soundEnabled).toBe(true);
  });

  it("RH2: sensoryIntensity 'high' keeps particles allowed", async () => {
    const served = serveChildView(childView({ sensoryIntensity: "high" }));
    const { result } = renderHook(() => useGameFeel(CHILD_ID), { wrapper: wrapper() });

    await settleAfter(served);
    expect(result.current.particlesAllowed).toBe(true);
    expect(result.current.maxParticles).toBe(MAX_PARTICLES);
  });

  it("RH2: Quiet Mode still disables particles even when caregiver settings are permissive", async () => {
    setQuietMode(CHILD_ID, true);
    const served = serveChildView(childView({ sensoryIntensity: "high" }));
    const { result } = renderHook(() => useGameFeel(CHILD_ID), { wrapper: wrapper() });

    await settleAfter(served);
    expect(result.current.particlesAllowed).toBe(false);
    expect(result.current.maxParticles).toBe(0);
  });

  it("RH2: caregiver soundEnabled=false is exposed as soundEnabled=false", async () => {
    serveChildView(childView({ soundEnabled: false }));
    const { result } = renderHook(() => useGameFeel(CHILD_ID), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.soundEnabled).toBe(false));
  });

  it("RH2: requests the child-view for the hook's childId", async () => {
    const seen: (string | null)[] = [];
    setQuietMode(42, false);
    server.use(
      http.get(CHILD_VIEW_PATH, ({ request }) => {
        seen.push(new URL(request.url).searchParams.get("childId"));
        return HttpResponse.json(childView({ childId: 42, soundEnabled: false }));
      }),
    );
    const { result } = renderHook(() => useGameFeel(42), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.soundEnabled).toBe(false));
    expect(seen).toContain("42");
  });

  describe("RH2 edge: child-view not yet loaded behaves exactly as today", () => {
    it("RH2: loading — OS off, Quiet off → full particles, motion on, soundEnabled defaults to true", async () => {
      const pending = serveChildViewPending();
      const { result } = renderHook(() => useGameFeel(CHILD_ID), { wrapper: wrapper() });

      await waitFor(() => expect(pending.hits).toBeGreaterThan(0));
      expect(result.current.reducedMotion).toBe(false);
      expect(result.current.particlesAllowed).toBe(true);
      expect(result.current.maxParticles).toBe(MAX_PARTICLES);
      expect(result.current.soundEnabled).toBe(true);
    });

    it("RH2: loading — OS reduced-motion pref still applies", async () => {
      mockReducedMotion(true);
      const pending = serveChildViewPending();
      const { result } = renderHook(() => useGameFeel(CHILD_ID), { wrapper: wrapper() });

      await waitFor(() => expect(pending.hits).toBeGreaterThan(0));
      expect(result.current.reducedMotion).toBe(true);
      expect(result.current.maxParticles).toBe(0);
      expect(result.current.soundEnabled).toBe(true);
    });

    it("RH2: childId null → no child-view request; calm default as today; soundEnabled true", async () => {
      const served = serveChildView(childView({ soundEnabled: false, reducedMotion: true }));
      const { result } = renderHook(() => useGameFeel(null), { wrapper: wrapper() });

      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });
      expect(served.hits).toBe(0);
      expect(result.current.reducedMotion).toBe(false);
      expect(result.current.particlesAllowed).toBe(false);
      expect(result.current.soundEnabled).toBe(true);
    });
  });

  describe("RH2 edge: child-view 404 / error falls back to today's behaviour", () => {
    for (const status of [404, 500] as const) {
      it(`RH2: child-view ${status} → OS/Quiet-only behaviour and soundEnabled true`, async () => {
        const served = serveChildView(null, status);
        const { result } = renderHook(() => useGameFeel(CHILD_ID), { wrapper: wrapper() });

        await settleAfter(served);
        expect(result.current.reducedMotion).toBe(false);
        expect(result.current.particlesAllowed).toBe(true);
        expect(result.current.maxParticles).toBe(MAX_PARTICLES);
        expect(result.current.soundEnabled).toBe(true);
      });
    }

    it("RH2: child-view 404 with OS reduced-motion pref → still reduced", async () => {
      mockReducedMotion(true);
      const served = serveChildView(null, 404);
      const { result } = renderHook(() => useGameFeel(CHILD_ID), { wrapper: wrapper() });

      await settleAfter(served);
      expect(result.current.reducedMotion).toBe(true);
      expect(result.current.maxParticles).toBe(0);
    });
  });
});
