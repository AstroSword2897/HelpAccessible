import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { usePlayCommChrome } from "./usePlayCommChrome";

vi.mock("@/hooks/use-adaptive-state", () => ({
  useAdaptiveUiContract: () => ({ data: null }),
}));

vi.mock("@/hooks/learn-and-play/useQuietModeController", () => ({
  useQuietModeController: () => ({
    active: false,
    delta: null,
    baseline: null,
    cssVars: undefined,
    toggle: vi.fn(),
    restore: vi.fn(),
  }),
}));

const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast }),
}));

vi.mock("@/lib/voiceTts", () => ({
  speakBrowserText: vi.fn().mockResolvedValue(undefined),
}));

const dispatchFastSupport = vi.fn();
vi.mock("@/lib/learn-and-play/play-comm/dispatchFastSupport", () => ({
  dispatchFastSupport: (...args: unknown[]) => dispatchFastSupport(...args),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/child?mode=games", vi.fn()],
}));

describe("usePlayCommChrome", () => {
  beforeEach(() => {
    toast.mockReset();
    dispatchFastSupport.mockReset();
    sessionStorage.clear();
    dispatchFastSupport.mockImplementation(
      async (args: {
        item: { learnerSupportAction?: string; label: string };
        onLearnerSupport?: (action: string) => void;
      }) => {
        if (args.item.learnerSupportAction) {
          args.onLearnerSupport?.(args.item.learnerSupportAction);
          return "learner_support";
        }
        return "functional_support";
      },
    );
  });

  it("acknowledges mapped Fast Support Break with toast", async () => {
    const onLearnerSupport = vi.fn();
    const { result } = renderHook(() =>
      usePlayCommChrome({
        childId: 7,
        enabled: true,
        composeOpenDefault: false,
        onLearnerSupport,
        handleStopLocally: false,
      }),
    );

    await waitFor(() => {
      expect(result.current.sessionId.length).toBeGreaterThan(0);
    });

    act(() => {
      result.current.onFastSupportAction("break");
    });

    await waitFor(() => {
      expect(dispatchFastSupport).toHaveBeenCalled();
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Break" }));
    });
    expect(dispatchFastSupport.mock.calls[0][0]).toMatchObject({ contextId: undefined });
    expect(onLearnerSupport).toHaveBeenCalledWith("break_requested");
  });

  it("acknowledges new Fast Support ids without calling onLearnerSupport", async () => {
    const onLearnerSupport = vi.fn();
    const { result } = renderHook(() =>
      usePlayCommChrome({
        childId: 7,
        enabled: true,
        onLearnerSupport,
      }),
    );

    await waitFor(() => {
      expect(result.current.sessionId.length).toBeGreaterThan(0);
    });

    act(() => {
      result.current.onFastSupportAction("pause");
    });

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pause" }));
    });
    expect(dispatchFastSupport.mock.calls[0][0]).toMatchObject({ contextId: undefined });
    expect(onLearnerSupport).not.toHaveBeenCalled();
  });
});
