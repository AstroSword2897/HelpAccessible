/**
 * Playtime household-beta RUM. Observational only; never blocks the trial.
 *
 * One combined POST per sampled mount. No persistent child identity — a
 * per-mount rumSessionId is the only correlation key. childId may be used
 * server-side for illustrated-world cohort assignment (childId % 100) but
 * must never appear in this payload.
 */

export type UaClass = "ios_tablet" | "android_tablet" | "desktop" | "other";
export type VisualVariant = "illustrated" | "css_fallback";
export type TrafficType = "household" | "synthetic";
export type InteractiveStatus = "ok" | "timeout";
export type FpsStatus = "ok" | "abandoned" | "unavailable";
/** Where the activity's resources came from between mount and first interactive (see classifyLoadCache). */
export type LoadCache = "cached" | "cold" | "none" | "unavailable";

export type PlaytimeRumPayload = {
  rumSessionId: string;
  themeId: "train_station" | "dino_dig";
  visualVariant: VisualVariant;
  uaClass: UaClass;
  viewport: string;
  dpr: number;
  trafficType: TrafficType;
  interactiveStatus: InteractiveStatus;
  fpsStatus: FpsStatus;
  interactiveMs?: number;
  fps?: number;
  loadCache?: LoadCache;
};

/** Trial finished → result rendered, from the same sampled mount (same rumSessionId). */
export type PlaytimeRumTransitionPayload = {
  kind: "transition";
  rumSessionId: string;
  themeId: PlaytimeRumPayload["themeId"];
  visualVariant: VisualVariant;
  uaClass: UaClass;
  trafficType: TrafficType;
  transition: "trial_result";
  status: "ok" | "error";
  transitionMs: number;
};

export const DEFAULT_RUM_SAMPLE_RATE = 0.25;
const INTERACTIVE_TIMEOUT_MS = 8000;

export function rumSampleRate(): number {
  const raw = (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_LAP_RUM_SAMPLE_RATE;
  if (raw == null || raw === "") return DEFAULT_RUM_SAMPLE_RATE;
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n)) return DEFAULT_RUM_SAMPLE_RATE;
  return Math.max(0, Math.min(1, n));
}

export function shouldSampleRum(rate = rumSampleRate(), roll = Math.random()): boolean {
  if (rate <= 0) return false;
  if (rate >= 1) return true;
  return roll < rate;
}

export function classifyUa(ua = typeof navigator !== "undefined" ? navigator.userAgent : ""): UaClass {
  const u = ua.toLowerCase();
  if (/ipad/.test(u)) return "ios_tablet";
  if (/macintosh/.test(u) && typeof document !== "undefined" && "ontouchend" in document) {
    return "ios_tablet";
  }
  if (/android/.test(u) && (/tablet/.test(u) || /sm-t\d/.test(u))) return "android_tablet";
  if (/android/.test(u) && !/mobile/.test(u)) return "android_tablet";
  if (/iphone|ipod/.test(u)) return "other";
  if (/android/.test(u) && /mobile/.test(u)) return "other";
  if (/mozilla|chrome|safari|firefox/.test(u)) return "desktop";
  return "other";
}

export function captureViewport(): string {
  if (typeof window === "undefined") return "0x0";
  return `${window.innerWidth}x${window.innerHeight}`;
}

export function captureDpr(): number {
  if (typeof window === "undefined") return 1;
  const n = window.devicePixelRatio;
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function newRumSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `rum-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function postPlaytimeRum(payload: PlaytimeRumPayload | PlaytimeRumTransitionPayload): Promise<void> {
  try {
    await fetch("/api/learn-and-play/rum", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    // Fire-and-forget: telemetry must never surface an error to a child.
  }
}

export type InteractiveMeasurement =
  | { status: "ok"; ms: number }
  | { status: "timeout" };

function findFirstInteractive(root: ParentNode): Element | null {
  return root.querySelector(
    "[data-playtime-first-interactive], button.lap-trial-choice, [data-layer='interactive'] button",
  );
}

/**
 * Mount -> first interactive control. Uses performance.now() against startedAt
 * (also performance.now()). Timeout is an explicit status, never a fake latency.
 */
export function measureInteractiveMs(
  root: ParentNode,
  startedAt: number,
  timeoutMs = INTERACTIVE_TIMEOUT_MS,
): Promise<InteractiveMeasurement> {
  return new Promise((resolve) => {
    const now = () =>
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now();

    if (findFirstInteractive(root)) {
      resolve({ status: "ok", ms: Math.max(0, now() - startedAt) });
      return;
    }

    let timer: number | undefined;
    const obs = new MutationObserver(() => {
      if (!findFirstInteractive(root)) return;
      obs.disconnect();
      if (timer !== undefined) window.clearTimeout(timer);
      resolve({ status: "ok", ms: Math.max(0, now() - startedAt) });
    });
    obs.observe(root, { childList: true, subtree: true });

    timer = window.setTimeout(() => {
      obs.disconnect();
      resolve({ status: "timeout" });
    }, timeoutMs);
  });
}

type ResourceEntry = Pick<PerformanceResourceTiming, "startTime" | "transferSize" | "decodedBodySize">;

/**
 * Classifies the resources fetched in [from, to] (performance.now() times):
 *   cold        at least one came over the network (transferSize > 0, including a 304 revalidation)
 *   cached      every measurable one came from the HTTP cache (transferSize 0)
 *   none        nothing was fetched in the window (everything was already in memory)
 *   unavailable no Resource Timing, or only entries whose sizes the browser hides (cross-origin
 *               without Timing-Allow-Origin report decodedBodySize 0)
 */
export function classifyLoadCache(entries: readonly ResourceEntry[] | null, from: number, to: number): LoadCache {
  if (!entries) return "unavailable";
  const inWindow = entries.filter((e) => e.startTime >= from && e.startTime <= to);
  if (inWindow.length === 0) return "none";
  const measurable = inWindow.filter((e) => e.decodedBodySize > 0);
  if (measurable.length === 0) return "unavailable";
  return measurable.some((e) => e.transferSize > 0) ? "cold" : "cached";
}

function resourceEntries(): ResourceEntry[] | null {
  if (typeof performance === "undefined" || typeof performance.getEntriesByType !== "function") return null;
  return performance.getEntriesByType("resource") as PerformanceResourceTiming[];
}

/** How long to wait for images still loading at first interaction before calling the mount cold. */
export const LOAD_SETTLE_TIMEOUT_MS = 8000;

type LoadableImage = Pick<HTMLImageElement, "complete" | "addEventListener" | "removeEventListener">;

/** Resolves true once every image has loaded or failed, false if the timeout comes first. */
export function waitForImagesToSettle(
  images: readonly LoadableImage[],
  timeoutMs = LOAD_SETTLE_TIMEOUT_MS,
): Promise<boolean> {
  const pending = images.filter((img) => !img.complete);
  if (pending.length === 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    let left = pending.length;
    const cleanup = () => {
      window.clearTimeout(timer);
      for (const img of pending) {
        img.removeEventListener("load", onSettled);
        img.removeEventListener("error", onSettled);
      }
    };
    const onSettled = () => {
      left -= 1;
      if (left > 0) return;
      cleanup();
      resolve(true);
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(false);
    }, timeoutMs);
    for (const img of pending) {
      img.addEventListener("load", onSettled, { once: true });
      img.addEventListener("error", onSettled, { once: true });
    }
  });
}

/**
 * Where the resources requested between mount and first interaction came from. Resource Timing
 * lists a request only once its response has finished, and a choice can become interactive while
 * scene images are still downloading, so this first waits for the images under `root` that are
 * still loading at that moment. One still loading at the limit is counted as cold: a response from
 * the HTTP cache doesn't take that long.
 */
async function loadCacheAtInteractive(root: ParentNode, from: number, to: number): Promise<LoadCache> {
  const loading = Array.from(root.querySelectorAll("img")).filter((img) => !img.complete);
  const settled = await waitForImagesToSettle(loading);
  return settled ? classifyLoadCache(resourceEntries(), from, to) : "cold";
}

export type FpsMeasurement =
  | { status: "ok"; fps: number }
  | { status: "abandoned" }
  | { status: "unavailable" };

/**
 * Steady rAF sample after visual-ready. visibilitychange abandons immediately
 * so a hidden tab cannot report a bogus low fps.
 */
export function sampleSteadyFps(durationMs = 2000): Promise<FpsMeasurement> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== "function") {
      resolve({ status: "unavailable" });
      return;
    }
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      resolve({ status: "abandoned" });
      return;
    }

    let frames = 0;
    let start: number | null = null;
    let settled = false;

    const finish = (value: FpsMeasurement) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(bailout);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onHidden);
      }
      resolve(value);
    };

    const onHidden = () => {
      if (document.visibilityState === "hidden") finish({ status: "abandoned" });
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onHidden);
    }

    const bailout = window.setTimeout(() => finish({ status: "abandoned" }), durationMs * 3 + 1000);

    const tick = (t: number) => {
      if (settled) return;
      if (start === null) {
        start = t;
        requestAnimationFrame(tick);
        return;
      }
      frames += 1;
      const elapsed = t - start;
      if (elapsed < durationMs) {
        requestAnimationFrame(tick);
        return;
      }
      finish(elapsed > 0 ? { status: "ok", fps: (frames * 1000) / elapsed } : { status: "unavailable" });
    };

    requestAnimationFrame(tick);
  });
}

export function schedulePlaytimeRum(opts: {
  themeId: "train_station" | "dino_dig";
  visualVariant: VisualVariant;
  trafficType?: TrafficType;
  root: ParentNode;
  startedAt: number;
  sampled?: boolean;
  rumSessionId?: string;
}): void {
  if (!(opts.sampled ?? shouldSampleRum())) return;

  void (async () => {
    const rumSessionId = opts.rumSessionId ?? newRumSessionId();
    const uaClass = classifyUa();
    const viewport = captureViewport();
    const dpr = captureDpr();
    const trafficType = opts.trafficType ?? "household";

    // The images still loading are captured the moment the first control becomes interactive.
    const interactiveP = measureInteractiveMs(opts.root, opts.startedAt).then(async (interactive) => ({
      interactive,
      loadCache:
        interactive.status === "ok"
          ? await loadCacheAtInteractive(opts.root, opts.startedAt, opts.startedAt + interactive.ms)
          : undefined,
    }));
    const fpsP = sampleSteadyFps();
    const [{ interactive, loadCache }, fps] = await Promise.all([interactiveP, fpsP]);

    const payload: PlaytimeRumPayload = {
      rumSessionId,
      themeId: opts.themeId,
      visualVariant: opts.visualVariant,
      uaClass,
      viewport,
      dpr,
      trafficType,
      interactiveStatus: interactive.status,
      fpsStatus: fps.status,
    };
    if (interactive.status === "ok") {
      payload.interactiveMs = interactive.ms;
      payload.loadCache = loadCache;
    }
    if (fps.status === "ok") payload.fps = fps.fps;

    await postPlaytimeRum(payload);
  })();
}

/**
 * Reports trial finished → result rendered for a sampled mount. Pass the mount's sampling decision and
 * rumSessionId so both measurements describe the same visit. Fire-and-forget, like the mount payload.
 */
export function reportTrialResultTransition(opts: {
  sampled: boolean;
  rumSessionId: string;
  themeId: PlaytimeRumPayload["themeId"];
  visualVariant: VisualVariant;
  trafficType?: TrafficType;
  startedAt: number;
  endedAt: number;
  status: "ok" | "error";
}): void {
  if (!opts.sampled) return;
  void postPlaytimeRum({
    kind: "transition",
    rumSessionId: opts.rumSessionId,
    themeId: opts.themeId,
    visualVariant: opts.visualVariant,
    uaClass: classifyUa(),
    trafficType: opts.trafficType ?? "household",
    transition: "trial_result",
    status: opts.status,
    transitionMs: Math.min(120_000, Math.max(0, opts.endedAt - opts.startedAt)),
  });
}
