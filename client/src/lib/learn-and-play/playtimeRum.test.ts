import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RUM_SAMPLE_RATE,
  LOAD_SETTLE_TIMEOUT_MS,
  classifyLoadCache,
  classifyUa,
  measureInteractiveMs,
  postPlaytimeRum,
  reportTrialResultTransition,
  sampleSteadyFps,
  schedulePlaytimeRum,
  shouldSampleRum,
  waitForImagesToSettle,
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

  describe("classifyLoadCache (AUX-146)", () => {
    const entry = (startTime: number, transferSize: number, decodedBodySize: number) => ({
      startTime,
      transferSize,
      decodedBodySize,
    });

    it("is cold when anything in the window came over the network, cached when none did", () => {
      expect(classifyLoadCache([entry(110, 0, 900), entry(150, 4200, 4000)], 100, 400)).toBe("cold");
      expect(classifyLoadCache([entry(110, 0, 900), entry(150, 0, 4000)], 100, 400)).toBe("cached");
    });

    it("only looks at resources fetched between mount and first interactive", () => {
      expect(classifyLoadCache([entry(50, 4200, 4000), entry(500, 4200, 4000), entry(200, 0, 900)], 100, 400)).toBe("cached");
      expect(classifyLoadCache([entry(100, 4200, 4000)], 100, 400)).toBe("cold");
      expect(classifyLoadCache([entry(400, 4200, 4000)], 100, 400)).toBe("cold");
    });

    it("is none when nothing was fetched, unavailable when sizes are hidden or the API is missing", () => {
      expect(classifyLoadCache([], 100, 400)).toBe("none");
      expect(classifyLoadCache([entry(50, 4200, 4000)], 100, 400)).toBe("none");
      expect(classifyLoadCache([entry(150, 0, 0)], 100, 400)).toBe("unavailable");
      expect(classifyLoadCache(null, 100, 400)).toBe("unavailable");
    });
  });

  it("schedulePlaytimeRum labels the interactive sample with where its resources came from", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("requestAnimationFrame", undefined);
    const startedAt = performance.now();
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      // The marker is already present, so interactive is ~0 ms after mount: the window is [startedAt, ~startedAt].
      { startTime: startedAt, transferSize: 5120, decodedBodySize: 5000 },
    ] as unknown as PerformanceEntryList);
    const root = document.createElement("div");
    const btn = document.createElement("button");
    btn.setAttribute("data-playtime-first-interactive", "");
    root.appendChild(btn);

    schedulePlaytimeRum({ themeId: "train_station", visualVariant: "illustrated", root, startedAt, sampled: true });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as Record<string, unknown>;
    expect(body.interactiveStatus).toBe("ok");
    expect(body.loadCache).toBe("cold");
  });

  describe("scene images still loading at first interaction (AUX-146 review P1)", () => {
    /** An <img> the test controls: jsdom never loads images on its own. */
    function loadingImage(root: HTMLElement) {
      const img = document.createElement("img");
      Object.defineProperty(img, "complete", { value: false, configurable: true });
      root.appendChild(img);
      return {
        img,
        finish(event: "load" | "error") {
          Object.defineProperty(img, "complete", { value: true, configurable: true });
          img.dispatchEvent(new Event(event));
        },
      };
    }

    function interactiveRoot() {
      const root = document.createElement("div");
      const btn = document.createElement("button");
      btn.setAttribute("data-playtime-first-interactive", "");
      root.appendChild(btn);
      return root;
    }

    function setup() {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true });
      vi.stubGlobal("fetch", fetchMock);
      vi.stubGlobal("requestAnimationFrame", undefined);
      // Resource Timing lists a request only once its response has finished.
      const entries: Array<{ startTime: number; transferSize: number; decodedBodySize: number }> = [];
      vi.spyOn(performance, "getEntriesByType").mockImplementation(() => entries as unknown as PerformanceEntryList);
      const sentLoadCache = () => (JSON.parse(fetchMock.mock.calls[0][1].body as string) as { loadCache?: string }).loadCache;
      return { fetchMock, entries, sentLoadCache };
    }

    it("waits for them, so an image that finishes over the network makes the mount cold", async () => {
      const { fetchMock, entries, sentLoadCache } = setup();
      const startedAt = performance.now();
      const root = interactiveRoot();
      const scene = loadingImage(root);

      schedulePlaytimeRum({ themeId: "dino_dig", visualVariant: "illustrated", root, startedAt, sampled: true });
      // Interactive and FPS are both already settled; only the image is outstanding.
      await new Promise((resolve) => setTimeout(resolve, 20));
      entries.push({ startTime: startedAt, transferSize: 90_000, decodedBodySize: 88_000 });
      scene.finish("load");

      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      expect(sentLoadCache()).toBe("cold");
    });

    it("counts an image that loaded from the HTTP cache as cached", async () => {
      const { fetchMock, entries, sentLoadCache } = setup();
      const startedAt = performance.now();
      const root = interactiveRoot();
      const scene = loadingImage(root);

      schedulePlaytimeRum({ themeId: "dino_dig", visualVariant: "illustrated", root, startedAt, sampled: true });
      entries.push({ startTime: startedAt, transferSize: 0, decodedBodySize: 88_000 });
      scene.finish("load");

      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      expect(sentLoadCache()).toBe("cached");
    });

    it("reports cold when an image is still loading at the settle limit", async () => {
      vi.useFakeTimers();
      const { fetchMock, sentLoadCache } = setup();
      const root = interactiveRoot();
      loadingImage(root);

      schedulePlaytimeRum({ themeId: "dino_dig", visualVariant: "illustrated", root, startedAt: performance.now(), sampled: true });
      await vi.advanceTimersByTimeAsync(LOAD_SETTLE_TIMEOUT_MS - 1);
      expect(fetchMock).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);

      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      expect(sentLoadCache()).toBe("cold");
    });

    it("waitForImagesToSettle resolves on load or error and stops listening", async () => {
      const root = document.createElement("div");
      const a = loadingImage(root);
      const b = loadingImage(root);
      const removed = vi.spyOn(a.img, "removeEventListener");

      const settled = waitForImagesToSettle([a.img, b.img], 1_000);
      a.finish("load");
      b.finish("error");

      await expect(settled).resolves.toBe(true);
      expect(removed).toHaveBeenCalled();
      await expect(waitForImagesToSettle([], 1_000)).resolves.toBe(true);
    });
  });

  describe("reportTrialResultTransition (AUX-146)", () => {
    const base = () => ({
      rumSessionId: crypto.randomUUID(),
      themeId: "dino_dig" as const,
      visualVariant: "css_fallback" as const,
      startedAt: 1_000,
      endedAt: 1_640,
      status: "ok" as const,
    });

    it("posts the transition for a sampled mount, with its rumSessionId and no child id", async () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true });
      vi.stubGlobal("fetch", fetchMock);
      const opts = base();

      reportTrialResultTransition({ ...opts, sampled: true });

      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as Record<string, unknown>;
      expect(body).toMatchObject({
        kind: "transition",
        transition: "trial_result",
        status: "ok",
        transitionMs: 640,
        rumSessionId: opts.rumSessionId,
        trafficType: "household",
      });
      expect(body).not.toHaveProperty("childId");
    });

    it("sends nothing for an unsampled mount, and caps the duration at 120 s", async () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true });
      vi.stubGlobal("fetch", fetchMock);

      reportTrialResultTransition({ ...base(), sampled: false });
      reportTrialResultTransition({ ...base(), sampled: true, endedAt: 500_000, status: "error" });

      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as Record<string, unknown>;
      expect(body).toMatchObject({ status: "error", transitionMs: 120_000 });
    });
  });
});
