/** @vitest-environment node */
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const recordVoiceEnrollmentRequest = vi.hoisted(() => vi.fn());
vi.mock("./observability/metrics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./observability/metrics")>()),
  recordVoiceEnrollmentRequest,
}));
vi.mock("./voiceTelemetry", () => ({ recordSystemVoiceEvent: vi.fn(async () => undefined) }));

import { proxyVoiceEnroll } from "./voiceTtsProxy";

const enrollArgs = () => ({
  childId: randomInt(1, 1_000_000),
  clips: [{ audioBase64: randomBytes(2048).toString("base64"), mimeType: "audio/wav" as const }],
});

function respondWith(response: Response | Error) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      if (response instanceof Error) throw response;
      return response;
    }),
  );
}

beforeEach(() => {
  recordVoiceEnrollmentRequest.mockClear();
  vi.stubEnv("VOICE_TTS_SERVICE_URL", "http://127.0.0.1:1");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("proxyVoiceEnroll records one enrollment outcome per request (AUX-60)", () => {
  it("success when the voice service returns an enrollment id", async () => {
    const enrollmentId = randomUUID();
    respondWith(Response.json({ enrollment_id: enrollmentId }));

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ enrollmentId });
    expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["success"]]);
  });

  it("not_configured when VOICE_TTS_SERVICE_URL is unset", async () => {
    vi.stubEnv("VOICE_TTS_SERVICE_URL", "");

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ status: 503 });
    expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["not_configured"]]);
  });

  it("unreachable when the request never reaches the voice service", async () => {
    respondWith(new TypeError("fetch failed"));

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ status: 502 });
    expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["unreachable"]]);
  });

  it("upstream_client_error for a 4xx, such as a clip that is too short", async () => {
    respondWith(new Response("Speaker audio too short", { status: 400 }));

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ status: 400 });
    expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["upstream_client_error"]]);
  });

  it("upstream_server_error for a 5xx", async () => {
    respondWith(new Response("Enrollment failed while encoding voice samples", { status: 500 }));

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ status: 500 });
    expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["upstream_server_error"]]);
  });

  it("bad_response for a 2xx without an enrollment id", async () => {
    respondWith(Response.json({ unexpected: true }));

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ status: 502 });
    expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["bad_response"]]);
  });
});
