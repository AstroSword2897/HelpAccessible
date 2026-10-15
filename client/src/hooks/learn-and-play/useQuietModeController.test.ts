import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { clearQuietModePersisted } from "@/lib/learn-and-play/play-comm/quietModePersist";
import { useQuietModeController } from "./useQuietModeController";

describe("useQuietModeController", () => {
  afterEach(() => {
    clearQuietModePersisted(3);
    vi.restoreAllMocks();
  });

  it("defaults to calm mode when LAP chrome is enabled", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { result } = renderHook(() => useQuietModeController(3, true));
    await waitFor(() => {
      expect(result.current.active).toBe(true);
    });
    expect(result.current.delta).toBeTruthy();
    // Quiet Mode is a client overlay: turning it on sends nothing, so it can't emit an overload event.
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does not turn calm mode off when toggle is pressed", async () => {
    const { result } = renderHook(() => useQuietModeController(3, true));
    await waitFor(() => {
      expect(result.current.active).toBe(true);
    });
    act(() => {
      result.current.toggle();
    });
    expect(result.current.active).toBe(true);
    act(() => {
      result.current.restore();
    });
    expect(result.current.active).toBe(true);
  });

  it("is inert when disabled", () => {
    const { result } = renderHook(() => useQuietModeController(3, false));
    act(() => {
      result.current.toggle();
    });
    expect(result.current.active).toBe(false);
  });
});
