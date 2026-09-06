import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RUM_SAMPLE_RATE,
  classifyUa,
  measureInteractiveMs,
  postPlaytimeRum,
  sampleSteadyFps,
  schedulePlaytimeRum,
  shouldSampleRum,
} from "./playtimeRum";

function validPayload(over: Record<string, unknown> = {}) {
  return {
    rumSessionId: "rum-session-test-1",
    themeId: "train_station" as const,
    visualVariant: "css_fallback" as const,
    uaClass: "desktop" as const,
    viewport: "1024x768",
    dpr: 2,
    trafficType: "household" as const,
    interactiveStatus: "ok" as const,
    fpsStatus: "ok" as const,
    interactiveMs: 100,
    fps: 50,
    ...over,
  };
}

describe("playtimeRum", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("classifyUa maps tablet and desktop classes", () => {
    expect(classifyUa("Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X)")).toBe("ios_tablet");
    expect(classifyUa("Mozilla/5.0 (Linux; Android 10; SM-T510) Chrome/120.0 Mobile")).toBe(
      "android_tablet",
    );
    expect(classifyUa("Mozilla/5.0 (Linux; Android 13; Pixel 7) Chrome/120.0 Mobile")).toBe(
      "other",
    );
    expect(classifyUa("Mozilla/5.0 (Windows NT 10.0) Chrome/120.0")).toBe("desktop");
  });

  it("postPlaytimeRum posts a combined payload without childId and swallows errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    const payload = validPayload();
    await postPlaytimeRum(payload);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/learn-and-play/rum",
      expect.objectContaining({ method: "POST" }),
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as Record<string, unknown>;
    expect(body).not.toHaveProperty("childId");
    expect(body.rumSessionId).toBe("rum-session-test-1");
    expect(body.interactiveStatus).toBe("ok");
    expect(body.fpsStatus).toBe("ok");

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(postPlaytimeRum(validPayload())).resolves.toBeUndefined();
  });

  describe("sampling", () => {
    it("respects the rate bounds", () => {
      expect(shouldSampleRum(0)).toBe(false);
      expect(shouldSampleRum(1)).toBe(true);
      expect(shouldSampleRum(0.25, 0.1)).toBe(true);
      expect(shouldSampleRum(0.25, 0.9)).toBe(false);
      expect(DEFAULT_RUM_SAMPLE_RATE).toBeGreaterThan(0);
      expect(DEFAULT_RUM_SAMPLE_RATE).toBeLessThanOrEqual(1);
    });

    it("unsampled mounts send nothing", () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      const root = document.createElement("div");
      schedulePlaytimeRum({
        themeId: "train_station",
        visualVariant: "illustrated",
        root,
        startedAt: performance.now(),
        sampled: false,
      });

      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("measureInteractiveMs", () => {
    it("resolves ok when a marker already exists", async () => {
      const root = document.createElement("div");
      const btn = document.createElement("button");
      btn.setAttribute("data-playtime-first-interactive", "");
      root.appendChild(btn);

      const result = await measureInteractiveMs(root, performance.now() - 50);
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.ms).toBeGreaterThanOrEqual(0);
        expect(result.ms).toBeLessThan(5000);
      }
    });

    it("resolves ok when the marker appears later", async () => {
      const root = document.createElement("div");
      document.body.appendChild(root);

      const pending = measureInteractiveMs(root, performance.now());
      const btn = document.createElement("button");
      btn.className = "lap-trial-choice";
      root.appendChild(btn);

      await expect(pending).resolves.toMatchObject({ status: "ok" });
      root.remove();
    });

    it("resolves timeout, never a fake latency", async () => {
      vi.useFakeTimers();
      const root = document.createElement("div");

      const pending = measureInteractiveMs(root, performance.now(), 10);
      await vi.advanceTimersByTimeAsync(20);

      await expect(pending).resolves.toEqual({ status: "timeout" });
    });
  });

  describe("sampleSteadyFps", () => {
    it("returns abandoned when the tab is hidden", async () => {
      const spy = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      await expect(sampleSteadyFps(50)).resolves.toEqual({ status: "abandoned" });
      spy.mockRestore();
    });

    it("returns unavailable when rAF is missing", async () => {
      vi.stubGlobal("requestAnimationFrame", undefined);
      await expect(sampleSteadyFps(50)).resolves.toEqual({ status: "unavailable" });
    });

    it("computes frames per second over the window", async () => {
      let now = 0;
      vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
        now += 20;
        setTimeout(() => cb(now), 0);
        return 1;
      });

      const result = await sampleSteadyFps(100);
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.fps).toBeGreaterThan(40);
        expect(result.fps).toBeLessThan(60);
      }
    });

    it("abandons when visibilitychange fires mid-sample", async () => {
      vi.useFakeTimers();
      vi.stubGlobal("requestAnimationFrame", () => 1);

      const pending = sampleSteadyFps(2000);
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));

      await expect(pending).resolves.toEqual({ status: "abandoned" });
    });

    it("does not hang when rAF stops firing", async () => {
      vi.useFakeTimers();
      vi.stubGlobal("requestAnimationFrame", () => 1);

      const pending = sampleSteadyFps(100);
      await vi.advanceTimersByTimeAsync(100 * 3 + 1000 + 10);

      await expect(pending).resolves.toEqual({ status: "abandoned" });
    });
  });

  it("schedulePlaytimeRum posts one combined payload labeled synthetic when asked", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    const root = document.createElement("div");
    const btn = document.createElement("button");
    btn.setAttribute("data-playtime-first-interactive", "");
    root.appendChild(btn);

    let now = 0;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      now += 500;
      setTimeout(() => cb(now), 0);
      return 1;
    });

    schedulePlaytimeRum({
      themeId: "dino_dig",
      visualVariant: "illustrated",
      trafficType: "synthetic",
      root,
      startedAt: performance.now(),
      sampled: true,
      rumSessionId: "synthetic-session-1",
    });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as Record<string, unknown>;
    expect(body).not.toHaveProperty("childId");
    expect(body.trafficType).toBe("synthetic");
    expect(body.rumSessionId).toBe("synthetic-session-1");
    expect(body.themeId).toBe("dino_dig");
    expect(body.interactiveStatus).toBe("ok");
  });
});
