/** @vitest-environment node */
import { randomInt, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";

const lap = vi.hoisted(() => ({
  recordLapActivityInteractiveMs: vi.fn(),
  recordLapActivityTransitionMs: vi.fn(),
  recordLapFpsSample: vi.fn(),
}));
vi.mock("../observability/metrics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../observability/metrics")>()),
  ...lap,
}));

import { withApp } from "./learnAndPlayTestHarness";

const caregiver = () => ({ id: randomInt(1, 1_000_000), email: `${randomUUID()}@example.com`, name: "C" });

const mount = (extra: Record<string, unknown> = {}) => ({
  rumSessionId: randomUUID(),
  themeId: "train_station",
  visualVariant: "illustrated",
  uaClass: "ios_tablet",
  viewport: "1024x768",
  dpr: 2,
  trafficType: "household",
  interactiveStatus: "ok",
  fpsStatus: "ok",
  interactiveMs: 1800,
  fps: 58,
  ...extra,
});

const transition = (extra: Record<string, unknown> = {}) => ({
  kind: "transition",
  rumSessionId: randomUUID(),
  themeId: "dino_dig",
  visualVariant: "css_fallback",
  uaClass: "android_tablet",
  trafficType: "household",
  transition: "trial_result",
  status: "ok",
  transitionMs: 640,
  ...extra,
});

describe("Playtime RUM endpoint (AUX-146)", () => {
  beforeAll(() => {
    mswServer.close();
  });

  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    Object.values(lap).forEach((fn) => fn.mockClear());
  });

  it("records the load-cache label with the time-to-interactive sample", async () => {
    await withApp(caregiver(), async (request) => {
      const res = await request("POST", "/api/learn-and-play/rum", mount({ loadCache: "cold" }));

      expect(res.status).toBe(200);
      expect(lap.recordLapActivityInteractiveMs).toHaveBeenCalledWith(1800, "household", "cold");
    });
  });

  it("still accepts a mount payload from a client that sends no kind and no load cache", async () => {
    await withApp(caregiver(), async (request) => {
      const res = await request("POST", "/api/learn-and-play/rum", mount());

      expect(res.status).toBe(200);
      expect(lap.recordLapActivityInteractiveMs).toHaveBeenCalledWith(1800, "household", undefined);
      expect(lap.recordLapFpsSample).toHaveBeenCalledWith(false, "household");
    });
  });

  it("records a trial-result transition and nothing else", async () => {
    await withApp(caregiver(), async (request) => {
      const res = await request("POST", "/api/learn-and-play/rum", transition({ status: "error", transitionMs: 5200 }));

      expect(res.status).toBe(200);
      expect(lap.recordLapActivityTransitionMs).toHaveBeenCalledWith(5200, {
        transition: "trial_result",
        status: "error",
        trafficType: "household",
      });
      expect(lap.recordLapActivityInteractiveMs).not.toHaveBeenCalled();
      expect(lap.recordLapFpsSample).not.toHaveBeenCalled();
    });
  });

  it("refuses a child id, an unknown transition, an unknown load cache and a transition without a duration", async () => {
    await withApp(caregiver(), async (request) => {
      const refused = await Promise.all([
        request("POST", "/api/learn-and-play/rum", transition({ childId: randomInt(1, 1_000_000) })),
        request("POST", "/api/learn-and-play/rum", transition({ transition: "mission_start" })),
        request("POST", "/api/learn-and-play/rum", mount({ loadCache: "warm" })),
        request("POST", "/api/learn-and-play/rum", transition({ transitionMs: undefined })),
      ]);

      expect(refused.map((r) => r.status)).toEqual([400, 400, 400, 400]);
      expect(lap.recordLapActivityTransitionMs).not.toHaveBeenCalled();
      expect(lap.recordLapActivityInteractiveMs).not.toHaveBeenCalled();
    });
  });

  it("requires a signed-in caregiver", async () => {
    await withApp(null, async (request) => {
      const res = await request("POST", "/api/learn-and-play/rum", transition());

      expect(res.status).toBe(401);
      expect(lap.recordLapActivityTransitionMs).not.toHaveBeenCalled();
    });
  });
});
