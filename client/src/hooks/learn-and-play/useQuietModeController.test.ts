import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { clearQuietModePersisted } from "@/lib/learn-and-play/play-comm/quietModePersist";
import { useQuietModeController } from "./useQuietModeController";

describe("useQuietModeController", () => {
  afterEach(() => {
    clearQuietModePersisted(3);
  });

  it("toggles Quiet Mode as a client overlay without adaptive event names", () => {
    const { result } = renderHook(() => useQuietModeController(3, true));
    expect(result.current.active).toBe(false);

    act(() => {
      result.current.toggle();
    });
    expect(result.current.active).toBe(true);
    expect(result.current.delta).toBeTruthy();
    expect(JSON.stringify(result.current)).not.toContain("SENSORY_OVERLOAD_DETECTED");

    act(() => {
      result.current.restore();
    });
    expect(result.current.active).toBe(false);
    expect(result.current.delta).toBeNull();
  });

  it("is inert when disabled", () => {
    const { result } = renderHook(() => useQuietModeController(3, false));
    act(() => {
      result.current.toggle();
    });
    expect(result.current.active).toBe(false);
  });
});
