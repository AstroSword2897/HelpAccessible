import { renderHook } from "@testing-library/react";
import { randomInt } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ state: { user: null as { id: number } | null, isLoading: true } }));
const setOwner = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => auth.state }));
vi.mock("@/lib/voiceTelemetryQueue", () => ({ getVoiceTelemetryQueue: () => ({ setOwner }) }));

import { useVoiceTelemetryOwner } from "./use-voice-telemetry-owner";

describe("useVoiceTelemetryOwner (PR #189 review)", () => {
  beforeEach(() => {
    setOwner.mockClear();
    auth.state = { user: null, isLoading: true };
  });

  it("keeps the queue paused while the session is loading", () => {
    renderHook(() => useVoiceTelemetryOwner());

    expect(setOwner).not.toHaveBeenCalled();
  });

  it("hands the queue the signed-in account, then the next account after a switch", () => {
    const first = randomInt(1, 1_000_000);
    const second = first + 1;
    auth.state = { user: { id: first }, isLoading: false };
    const { rerender } = renderHook(() => useVoiceTelemetryOwner());

    auth.state = { user: { id: second }, isLoading: false };
    rerender();

    expect(setOwner.mock.calls).toEqual([[String(first)], [String(second)]]);
  });

  it("tells the queue when no one is signed in", () => {
    auth.state = { user: null, isLoading: false };

    renderHook(() => useVoiceTelemetryOwner());

    expect(setOwner).toHaveBeenCalledWith(null);
  });
});
