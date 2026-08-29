import { describe, expect, it, vi } from "vitest";
import { DEFAULT_FAST_SUPPORT_TRAY, objectHasBannedPlayCommField } from "@shared/learn-and-play/play-comm";
import { dispatchFastSupport } from "./dispatchFastSupport";

describe("dispatchFastSupport", () => {
  it("maps break/stop/help/more_time to onLearnerSupport", async () => {
    const onLearnerSupport = vi.fn();
    const mapped = DEFAULT_FAST_SUPPORT_TRAY.filter((i) => i.learnerSupportAction);
    for (const item of mapped) {
      const kind = await dispatchFastSupport({
        item,
        childId: "1",
        sessionId: "s",
        onLearnerSupport,
      });
      expect(kind).toBe("learner_support");
    }
    expect(onLearnerSupport.mock.calls.map((c) => c[0])).toEqual([
      "break_requested",
      "stop_requested",
      "help_requested",
      "more_time_requested",
    ]);
  });

  it("POSTs new ids to functional_support_events without scoring fields", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 201 });
    vi.stubGlobal("fetch", fetchMock);
    const onLearnerSupport = vi.fn();
    const quiet = DEFAULT_FAST_SUPPORT_TRAY.find((i) => i.id === "quiet")!;
    const kind = await dispatchFastSupport({
      item: quiet,
      childId: "1",
      sessionId: "s",
      onLearnerSupport,
    });
    expect(kind).toBe("functional_support");
    expect(onLearnerSupport).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/play-comm/events/functional-support");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.eventType).toBe("functional_support_requested");
    expect(body.responseId).toBe("quiet");
    expect(body.contextId).toBeUndefined();
    expect(objectHasBannedPlayCommField(body)).toBeNull();
    vi.unstubAllGlobals();
  });

  it("includes contextId on Fast Support POSTs when provided", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 201 });
    vi.stubGlobal("fetch", fetchMock);
    const quiet = DEFAULT_FAST_SUPPORT_TRAY.find((i) => i.id === "quiet")!;
    await dispatchFastSupport({
      item: quiet,
      childId: "1",
      sessionId: "s",
      contextId: "transition",
    });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.contextId).toBe("transition");
    vi.unstubAllGlobals();
  });
});
